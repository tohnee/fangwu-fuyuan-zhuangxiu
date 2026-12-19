"""Simulate a concurrent change at the GitHub boundary. No network requests."""

import unittest
from unittest.mock import patch
import upload_github as upload


class Publish(unittest.TestCase):
    def test_branch_advance_fails_closed(self):
        def api(method, path, token, data=None):
            if path == "/user":
                return 200, dict(login="test")
            if path == "/user/repos":
                return 422, dict(message="already exists")
            if method == "GET" and "/ref/heads/" in path:
                return 200, dict(object=dict(sha="old"))
            if method == "GET":
                return 200, dict(tree=dict(sha="base"))
            if path.endswith("/git/refs"):
                return 422, dict(message="Reference already exists")
            if method == "PATCH":
                # A concurrent commit has arrived. Only a forced update could discard it.
                if data.get("force"):
                    return 200, {}
                return 422, dict(message="Not a fast forward")
            return 201, dict(sha="new")

        with (
            patch.object(upload, "req", api),
            patch.object(upload, "git_files", return_value=["README.md"]),
            patch.dict(upload.os.environ, GITHUB_TOKEN="offline"),
            patch.object(upload.sys, "argv", ["upload", "--repo", "sample"]),
        ):
            with self.assertRaises(SystemExit) as stop:
                upload.main()
            self.assertNotEqual(stop.exception.code, 0)
