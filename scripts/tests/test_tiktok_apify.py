"""Regression tests for scripts/tiktok_apify.py (read-only Apify TikTok research).

Covers the audited claims:
  1 token source: os.environ APIFY_TOKEN, else repo-root .env only
  2 token travels only in the Authorization: Bearer header
  3 token scrubbed from every error path, never in a traceback
  4 failure modes exit non-zero
  5 hard cap of 10 clamped, not bypassable from the CLI
  6 output contract: keys/order, text <= 180, notes on stderr
  7 stdlib only

Run: python3 -m unittest discover -s scripts/tests -t .
"""
import ast
import contextlib
import importlib.util
import io
import json
import sys
import tempfile
import unittest
import unittest.mock
import urllib.error
import urllib.request
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "tiktok_apify.py"
TOKEN = "TKN_test_secret_value"

spec = importlib.util.spec_from_file_location("tiktok_apify", SCRIPT)
tt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tt)

ITEMS = [
    {"authorMeta": {"name": "randt_innova"}, "text": "x" * 300, "playCount": 111,
     "diggCount": 22, "commentCount": 3, "shareCount": 4, "collectCount": 5,
     "createTimeISO": "2024-05-01T10:00:00.000Z",
     "hashtags": [{"name": "posnicaragua"}, "#puntodeventa"],
     "webVideoUrl": "https://www.tiktok.com/@a/video/1"},
    {"author": "otro", "desc": "corto", "playCount": 7, "diggCount": 1, "commentCount": 0,
     "shareCount": 0, "collectCount": 0, "createTime": 1714568400, "hashtags": [],
     "webVideoUrl": "https://www.tiktok.com/@a/video/2"},
    {"id": "abc", "text": "sin url", "playCount": 9},
]


class Response:
    def __init__(self, body):
        self.body = body

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class TikTokApifyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.sent = {}
        self.response = Response(json.dumps(ITEMS).encode())
        self.raise_with = None
        self._real_urlopen = urllib.request.urlopen

        def fake(req, timeout=None):
            self.sent = {"url": req.full_url, "headers": dict(req.headers),
                         "body": req.data.decode() if req.data else ""}
            if self.raise_with is not None:
                raise self.raise_with
            return self.response

        urllib.request.urlopen = fake

    def tearDown(self):
        urllib.request.urlopen = self._real_urlopen
        self.temp.cleanup()

    def run_main(self, *args):
        out, err = io.StringIO(), io.StringIO()
        code = 0
        try:
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = tt.main(["tiktok_apify"] + list(args))
        except SystemExit as exit_error:
            code = exit_error.code if isinstance(exit_error.code, int) else 1
        return code, out.getvalue(), err.getvalue()

    def use_env_file(self, text):
        path = self.root / "env_file"
        path.write_text(text, encoding="utf-8")
        tt.ENV_FILE = path
        return path

    # --- claim 1: token source -------------------------------------------
    def test_token_from_env_beats_file(self):
        self.use_env_file('APIFY_TOKEN="FROM_FILE"\nOTHER=1\n')
        with unittest.mock.patch.dict("os.environ", {"APIFY_TOKEN": TOKEN}):
            self.assertEqual(tt.read_token(), TOKEN)

    def test_token_parsed_from_file_only_via_env_file(self):
        self.use_env_file('# comment\nOTHER=skip\nAPIFY_TOKEN="FROM_FILE"\n'
                          "APIFY_TOKEN=later\n")
        with unittest.mock.patch.dict("os.environ", {}, clear=True):
            self.assertEqual(tt.read_token(), "FROM_FILE")
        self.assertEqual(Path(tt.ENV_FILE).name, "env_file")  # monkeypatched path used
        self.assertNotIn("admin_backend", SCRIPT.read_text(encoding="utf-8"))

    # --- claim 2: header only --------------------------------------------
    def test_token_only_in_authorization_header(self):
        with unittest.mock.patch.dict("os.environ", {"APIFY_TOKEN": TOKEN}):
            code, out, _err = self.run_main("hashtag", "puntodeventa", "10")
        self.assertEqual(code, 0)
        self.assertEqual(self.sent["headers"]["Authorization"], "Bearer " + TOKEN)
        self.assertNotIn(TOKEN, self.sent["url"])
        self.assertNotIn(TOKEN, self.sent["body"])
        self.assertNotIn(TOKEN, out)
        self.assertNotIn(TOKEN, json.dumps(
            {k: v for k, v in self.sent["headers"].items() if k != "Authorization"}))

    # --- claim 3: error paths scrub --------------------------------------
    def test_token_scrubbed_from_http_error(self):
        self.raise_with = urllib.error.HTTPError(
            "https://api.apify.com/x", 401, "Unauthorized", {},
            io.BytesIO(('{"error":"bad token %s"}' % TOKEN).encode()))
        with unittest.mock.patch.dict("os.environ", {"APIFY_TOKEN": TOKEN}):
            code, out, err = self.run_main("hashtag", "x", "10")
        self.assertEqual(code, 1)
        self.assertNotIn(TOKEN, err)
        self.assertNotIn(TOKEN, out)
        self.assertIn("***", err)
        self.assertNotIn("Traceback", err)

    def test_token_scrubbed_from_network_and_body_errors(self):
        cases = [
            urllib.error.URLError("no route for " + TOKEN),
            OSError("socket for " + TOKEN),
        ]
        for raised in cases:
            self.raise_with = raised
            with unittest.mock.patch.dict("os.environ", {"APIFY_TOKEN": TOKEN}):
                code, out, err = self.run_main("profile", "x", "5")
            self.assertEqual(code, 1, raised)
            self.assertNotIn(TOKEN, err, raised)
            self.assertNotIn("Traceback", err, raised)
        self.raise_with = None
        self.response = Response(
            ('{"error":"bad token %s"}' % TOKEN).encode())
        with unittest.mock.patch.dict("os.environ", {"APIFY_TOKEN": TOKEN}):
            code, _out, err = self.run_main("profile", "x", "5")
        self.assertEqual(code, 1)
        self.assertNotIn(TOKEN, err)

    def test_non_json_body_exits_nonzero(self):
        self.response = Response(b"<html>oops</html>")
        with unittest.mock.patch.dict("os.environ", {"APIFY_TOKEN": TOKEN}):
            code, out, err = self.run_main("profile", "x", "5")
        self.assertEqual(code, 1)
        self.assertEqual(out, "")
        self.assertIn("non-JSON", err)

    # --- claim 4: failure modes ------------------------------------------
    def test_missing_token_exits_nonzero(self):
        tt.ENV_FILE = self.root / "absent_env_file"
        with unittest.mock.patch.dict("os.environ", {}, clear=True):
            code, _out, err = self.run_main("hashtag", "x", "10")
        self.assertEqual(code, 1)
        self.assertIn("missing APIFY_TOKEN", err)
        self.assertEqual(self.sent, {})

    def test_bad_limits_and_unknown_mode_exit_nonzero(self):
        with unittest.mock.patch.dict("os.environ", {"APIFY_TOKEN": TOKEN}):
            for args in (("hashtag", "x", "abc"), ("hashtag", "x", "0"),
                         ("hashtag", "x", "-3"), ("hashtag", "x", "10.5")):
                code, _out, err = self.run_main(*args)
                self.assertNotEqual(code, 0, args)
                self.assertIn("limit", err, args)
            code, _out, _err = self.run_main("video", "x", "10")
            self.assertNotEqual(code, 0)
        self.assertEqual(self.sent, {})

    def test_http_error_exits_nonzero(self):
        self.raise_with = urllib.error.HTTPError(
            "https://api.apify.com/x", 500, "Server", {}, io.BytesIO(b""))
        with unittest.mock.patch.dict("os.environ", {"APIFY_TOKEN": TOKEN}):
            code, _out, err = self.run_main("hashtag", "x", "10")
        self.assertEqual(code, 1)
        self.assertIn("Apify HTTP 500", err)

    # --- claim 5: hard cap ------------------------------------------------
    def test_limit_clamped_to_ten(self):
        with unittest.mock.patch.dict("os.environ", {"APIFY_TOKEN": TOKEN}):
            for requested in ("11", "1000", "999999999999999999999"):
                code, out, err = self.run_main("hashtag", "a", requested)
                self.assertEqual(code, 0, requested)
                self.assertEqual(json.loads(self.sent["body"])["resultsPerPage"], 10, requested)
                self.assertIn("clamped", err, requested)
                self.assertNotIn("clamped", out, requested)
            code, _out, err = self.run_main("hashtag", "a", "11", "5")
            self.assertEqual(json.loads(self.sent["body"])["resultsPerPage"], 10)
            code, _out, _err = self.run_main("hashtag", "a", "1")
            self.assertEqual(json.loads(self.sent["body"])["resultsPerPage"], 1)
        self.assertEqual(tt.MAX_RESULTS, 10)

    # --- claim 6: output contract ----------------------------------------
    def test_output_contract(self):
        with unittest.mock.patch.dict("os.environ", {"APIFY_TOKEN": TOKEN}):
            code, out, err = self.run_main("hashtag", "puntodeventa", "10")
        self.assertEqual(code, 0)
        records = json.loads(out)
        self.assertEqual(list(records[0].keys()),
                         ["author", "text", "playCount", "diggCount", "commentCount",
                          "shareCount", "collectCount", "createTimeISO", "hashtags",
                          "webVideoUrl"])
        self.assertEqual(len(records[0]["text"]), 180)
        self.assertEqual(records[0]["hashtags"], ["posnicaragua", "puntodeventa"])
        self.assertEqual(records[1]["author"], "otro")
        self.assertTrue(records[1]["createTimeISO"].startswith("2024-05-01"))
        self.assertIn("items=", err)
        self.assertIn("limit=10", err)

    def test_dedupe_and_non_dict_skipped(self):
        self.response = Response(json.dumps([
            {"text": "a", "webVideoUrl": "https://www.tiktok.com/@a/video/9"},
            {"text": "b", "webVideoUrl": "https://www.tiktok.com/@a/video/9"},
            "not-a-dict"]).encode())
        with unittest.mock.patch.dict("os.environ", {"APIFY_TOKEN": TOKEN}):
            code, out, _err = self.run_main("hashtag", "a", "10")
        self.assertEqual(code, 0)
        self.assertEqual([r["text"] for r in json.loads(out)], ["a"])

    # --- claim 7: stdlib only --------------------------------------------
    def test_stdlib_only(self):
        tree = ast.parse(SCRIPT.read_text(encoding="utf-8"))
        modules = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                modules.update(a.name.split(".")[0] for a in node.names)
            elif isinstance(node, ast.ImportFrom) and node.module:
                modules.add(node.module.split(".")[0])
        self.assertEqual(modules, {"__future__", "datetime", "http", "json",
                                   "os", "pathlib", "sys", "urllib"})
        self.assertTrue(all(name in sys.stdlib_module_names for name in modules))


if __name__ == "__main__":
    unittest.main()
