"""scripts/data-branch.sh save when another job saved meanwhile (29-30 Nov review): a clash on the same file stops the
save with an error and keeps the other job's work; a change to other files is put on top and saved. Uses throwaway
git repositories (the "race" is injected right before the first push in a copy of the script)."""
import os
import shutil
import subprocess
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}


def sh(cmd, cwd, env=ENV, check=True):
    return subprocess.run(cmd, cwd=cwd, env=env, shell=True, capture_output=True, text=True, check=check)


@unittest.skipUnless(shutil.which("git"), "git needed")
class SaveRaceTests(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.origin = os.path.join(self.d, "origin.git")
        sh(f"git init -q --bare {self.origin}", self.d)
        seed = os.path.join(self.d, "seed")
        os.makedirs(os.path.join(seed, "data"))
        with open(os.path.join(seed, "data", "state.json"), "w") as f:
            f.write('{"a":1}\n')
        sh(f"git init -q -b data && git add -A && git commit -qm seed && git push -q {self.origin} data", seed)
        with open(os.path.join(ROOT, "scripts", "data-branch.sh")) as f:
            self.script = f.read().replace('    mine=$(git rev-parse HEAD)\n', '    mine=$(git rev-parse HEAD)\n    eval "${RACE:-}"\n', 1)

    def tearDown(self):
        shutil.rmtree(self.d, ignore_errors=True)

    def job(self, name, files, race):
        w = os.path.join(self.d, name)
        os.makedirs(os.path.join(w, "scripts"))
        os.makedirs(os.path.join(w, "data"))
        with open(os.path.join(w, "scripts", "data-branch.sh"), "w") as f:
            f.write(self.script)
        for k, v in files.items():
            with open(os.path.join(w, "data", k), "w") as f:
                f.write(v)
        sh(f"git init -q && git remote add origin {self.origin} && git commit -q --allow-empty -m main", w)
        other = os.path.join(self.d, name + "-other")
        env = {**ENV, "RACE": f"git clone -q -b data {self.origin} {other} && (cd {other} && echo '{race}' > data/state.json && git commit -qam other && git push -q origin data)"}
        return sh("bash scripts/data-branch.sh save run", w, env=env, check=False)

    def published(self, name):
        return sh(f"git --git-dir={self.origin} show data:data/{name}", self.d).stdout.strip()

    def test_a_clash_stops_and_keeps_the_other_jobs_work(self):
        r = self.job("b", {"state.json": '{"a":"mine"}\n'}, '{"a":"theirs"}')
        self.assertNotEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("could not save", r.stderr)
        self.assertEqual(self.published("state.json"), '{"a":"theirs"}')

    def test_other_files_are_put_on_top(self):
        r = self.job("c", {"meta.json": '{"m":1}\n'}, '{"a":"theirs"}')
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual(self.published("meta.json"), '{"m":1}')
        self.assertEqual(self.published("state.json"), '{"a":"theirs"}')


if __name__ == "__main__":
    unittest.main()
