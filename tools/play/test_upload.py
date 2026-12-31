"""Checks for tools/play/upload.py without touching Google: run with python3 -m unittest."""
import io
import json
import os
import sys
import unittest
from contextlib import redirect_stdout
from unittest import mock

sys.path.insert(0, os.path.dirname(__file__))
import upload  # noqa: E402


class UploadTest(unittest.TestCase):
    def run_main(self, env, calls, extra=(), isfile=False):
        seen = []

        def fake_call(method, url, tok, body=None, data=None, content_type="application/json"):
            seen.append((method, url.split("/applications/")[1], body))
            return calls(method, url, body, len(seen))

        out = io.StringIO()
        with mock.patch.dict(os.environ, env, clear=True), \
                mock.patch.object(upload, "call", fake_call), \
                mock.patch.object(upload, "token", lambda info: "tok"), \
                mock.patch("builtins.open", mock.mock_open(read_data=b"aab")), \
                mock.patch.object(upload.os.path, "isfile", lambda p: isfile), redirect_stdout(out):
            code = upload.main(["--package", "com.example.app", "--aab", "x.aab", *extra])
        return code, out.getvalue(), seen

    def test_skips_without_a_service_account(self):
        code, out, seen = self.run_main({}, lambda *a: {})
        self.assertEqual(code, 0)
        self.assertIn("isn't set", out)
        self.assertEqual(seen, [])

    def test_uploads_and_commits_to_internal(self):
        def calls(method, url, body, n):
            if url.endswith("/edits"):
                return {"id": "e1"}
            if "/bundles" in url:
                return {"versionCode": 42}
            return {}
        code, out, seen = self.run_main({"PLAY_SERVICE_ACCOUNT_JSON": json.dumps({"x": 1})}, calls)
        self.assertEqual(code, 0)
        self.assertEqual([m for m, *_ in seen], ["POST", "POST", "PUT", "POST"])
        self.assertTrue(seen[2][1].endswith("/edits/e1/tracks/internal"))
        self.assertEqual(seen[2][2]["releases"][0], {"versionCodes": ["42"], "status": "completed"})
        self.assertTrue(seen[3][1].endswith("/edits/e1:commit"))
        self.assertIn("version 42", out)

    def test_sends_the_mapping_file_with_the_bundle(self):
        def calls(method, url, body, n):
            if url.endswith("/edits"):
                return {"id": "e1"}
            if "/bundles" in url:
                return {"versionCode": 42}
            return {}
        code, out, seen = self.run_main({"PLAY_SERVICE_ACCOUNT_JSON": "{}"}, calls,
                                        extra=["--mapping", "mapping.txt"], isfile=True)
        self.assertEqual(code, 0)
        self.assertTrue(seen[2][1].endswith("/edits/e1/deobfuscationFiles/42/proguard?uploadType=media"))
        self.assertTrue(seen[3][1].endswith("/edits/e1/tracks/internal"))
        self.assertIn("with its mapping file", out)

    def test_missing_mapping_file_still_sends_the_bundle(self):
        def calls(method, url, body, n):
            if url.endswith("/edits"):
                return {"id": "e1"}
            if "/bundles" in url:
                return {"versionCode": 42}
            return {}
        code, out, seen = self.run_main({"PLAY_SERVICE_ACCOUNT_JSON": "{}"}, calls,
                                        extra=["--mapping", "nope.txt"], isfile=False)
        self.assertEqual(code, 0)
        self.assertFalse(any("deobfuscationFiles" in u for _, u, _ in seen))
        self.assertIn("No mapping file", out)

    def test_bad_secret_says_so_instead_of_crashing(self):
        code, out, seen = self.run_main({"PLAY_SERVICE_ACCOUNT_JSON": "not json"}, lambda *a: {})
        self.assertEqual(code, 1)
        self.assertIn("isn't valid JSON", out)
        self.assertEqual(seen, [])

    def test_unpublished_app_gets_a_draft(self):
        def calls(method, url, body, n):
            if url.endswith("/edits"):
                return {"id": f"e{n}"}
            if "/bundles" in url:
                return {"versionCode": 7}
            if method == "PUT" and body["releases"][0]["status"] == "completed":
                raise upload.PlayError(400, "Only releases with status draft may be created on draft app.")
            return {}
        code, out, seen = self.run_main({"PLAY_SERVICE_ACCOUNT_JSON": "{}"}, calls)
        self.assertEqual(code, 0)
        self.assertEqual(seen[-2][2]["releases"][0]["status"], "draft")
        self.assertIn("as a draft", out)

    def test_unknown_app_says_upload_the_first_one_by_hand(self):
        def calls(method, url, body, n):
            raise upload.PlayError(404, "Package not found: com.example.app.")
        with mock.patch("sys.stderr", io.StringIO()):
            code, out, _ = self.run_main({"PLAY_SERVICE_ACCOUNT_JSON": "{}"}, calls)
        self.assertEqual(code, 1)
        self.assertIn("Upload the first .aab by hand", out)


if __name__ == "__main__":
    unittest.main()
