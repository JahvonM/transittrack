#!/usr/bin/env python3
"""Upload an Android App Bundle to a Google Play track (internal testing by default).

Used by the Store app and Passenger app workflows after a merge to main, so a
new build reaches Play without anyone downloading and uploading it by hand.

    PLAY_SERVICE_ACCOUNT_JSON='{...}' python3 tools/play/upload.py \
        --package com.mcsweenstransport.app --aab app.aab [--track internal] [--mapping mapping.txt]

Talks to the Google Play Developer API (androidpublisher v3) directly:
open an edit, upload the bundle (and R8's mapping file, so Play can decode
crash reports for that version), put its version on the track, commit.
Google requires the first bundle of a new app to be uploaded by hand in Play
Console; until then this stops with a message saying so.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request

API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications"
UPLOAD = "https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications"
SCOPE = "https://www.googleapis.com/auth/androidpublisher"


def token(info):
    from google.oauth2 import service_account
    from google.auth.transport.requests import Request

    creds = service_account.Credentials.from_service_account_info(info, scopes=[SCOPE])
    creds.refresh(Request())
    return creds.token


def call(method, url, tok, body=None, data=None, content_type="application/json"):
    payload = data if data is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(url, data=payload, method=method)
    req.add_header("Authorization", f"Bearer {tok}")
    if payload is not None:
        req.add_header("Content-Type", content_type)
    try:
        with urllib.request.urlopen(req, timeout=600) as res:
            raw = res.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raise PlayError(e.code, e.read().decode("utf-8", "replace")) from None


class PlayError(Exception):
    def __init__(self, status, text):
        super().__init__(f"Google Play answered {status}: {text[:600]}")
        self.status = status
        self.text = text


def explain(err, package):
    """A plain next step for the errors people actually hit."""
    t = err.text.lower()
    if err.status == 404 or "package not found" in t:
        return (f"Google Play doesn't know {package} yet, or the service account can't see it. "
                "Upload the first .aab by hand in Play Console, and give the service account access to this app "
                "(Play Console → Users and permissions).")
    if err.status in (401, 403):
        return ("The service account isn't allowed to release this app. In Play Console → Users and permissions, "
                "give it 'Release to testing tracks' for this app.")
    if "version code" in t and ("already" in t or "used" in t):
        return "This version number is already on Google Play. Run the workflow again to get a new number."
    return None


def release(tok, package, aab, track, status, mapping=None):
    edit = call("POST", f"{API}/{package}/edits", tok, body={})["id"]
    with open(aab, "rb") as f:
        bundle = call("POST", f"{UPLOAD}/{package}/edits/{edit}/bundles?uploadType=media", tok,
                      data=f.read(), content_type="application/octet-stream")
    code = bundle["versionCode"]
    if mapping:
        # The "deobfuscation file" Play asks for: decodes R8's short names in
        # crash reports for this version.
        with open(mapping, "rb") as f:
            call("POST", f"{UPLOAD}/{package}/edits/{edit}/deobfuscationFiles/{code}/proguard?uploadType=media",
                 tok, data=f.read(), content_type="application/octet-stream")
    call("PUT", f"{API}/{package}/edits/{edit}/tracks/{track}", tok,
         body={"track": track, "releases": [{"versionCodes": [str(code)], "status": status}]})
    call("POST", f"{API}/{package}/edits/{edit}:commit", tok)
    return code


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--package", required=True)
    p.add_argument("--aab", required=True)
    p.add_argument("--track", default="internal")
    p.add_argument("--mapping", default="", help="R8 mapping.txt for this bundle (optional)")
    a = p.parse_args(argv)
    mapping = a.mapping if a.mapping and os.path.isfile(a.mapping) else None
    if a.mapping and not mapping:
        print(f"::warning::No mapping file at {a.mapping}; sending the bundle without it.")

    raw = os.environ.get("PLAY_SERVICE_ACCOUNT_JSON", "").strip()
    if not raw:
        print("::notice::PLAY_SERVICE_ACCOUNT_JSON isn't set, so nothing was sent to Google Play. "
              "The .aab is still in this run's artifacts. See docs/releases.md.")
        return 0
    try:
        info = json.loads(raw)
    except ValueError:
        print("::error::PLAY_SERVICE_ACCOUNT_JSON isn't valid JSON. Paste the whole .json key file into the GitHub secret again.")
        return 1
    try:
        tok = token(info)
    except Exception as e:  # missing library, bad key, no network
        print(f"::error::Couldn't sign in to Google Play with the service account: {type(e).__name__}: {str(e)[:300]}")
        return 1
    try:
        try:
            code = release(tok, a.package, a.aab, a.track, "completed", mapping)
        except PlayError as e:
            # An app that has never been published only accepts draft releases.
            if "draft" not in e.text.lower():
                raise
            code = release(tok, a.package, a.aab, a.track, "draft", mapping)
            print(f"::notice::{a.package} isn't published yet, so version {code} went to {a.track} as a draft. "
                  "Roll it out in Play Console once the store listing is done.")
            return 0
    except PlayError as e:
        hint = explain(e, a.package)
        print(f"::error::{hint or e}")
        if hint:
            print(str(e), file=sys.stderr)
        return 1
    print(f"::notice::{a.package} version {code} is on the {a.track} track in Google Play"
          + (" with its mapping file." if mapping else "."))
    return 0


if __name__ == "__main__":
    sys.exit(main())
