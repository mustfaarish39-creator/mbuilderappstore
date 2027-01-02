#!/usr/bin/env python3
"""
Publish, update, or remove apps on M APP BUILDER STORE (GitHub Pages + Releases).
Requires only Python 3 stdlib, `git`, and the authenticated `gh` CLI.
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

STORE_ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = STORE_ROOT / "data" / "apps.json"
DEFAULT_REPO = "mustfaarish39-creator/mbuilderappstore"

EXT_TO_PLATFORM = {
    ".apk": ("android", "Android APK"),
    ".aab": ("android", "Android Bundle"),
    ".exe": ("windows", "Windows (.exe)"),
    ".msi": ("windows", "Windows (.msi)"),
    ".dmg": ("macos", "macOS (.dmg)"),
    ".pkg": ("macos", "macOS (.pkg)"),
    ".appimage": ("linux", "Linux AppImage"),
    ".deb": ("linux", "Linux (.deb)"),
    ".rpm": ("linux", "Linux (.rpm)"),
    ".zip": ("zip", "ZIP Archive"),
    ".tar.gz": ("zip", "Archive (.tar.gz)"),
}


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug or "app"


def format_size(num_bytes: int) -> str:
    if num_bytes >= 1024**3:
        return f"{num_bytes / (1024**3):.2f} GB"
    if num_bytes >= 1024**2:
        return f"{num_bytes / (1024**2):.1f} MB"
    if num_bytes >= 1024:
        return f"{round(num_bytes / 1024)} KB"
    return f"{num_bytes} B"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def detect_platform(file_path: Path) -> tuple[str, str]:
    lower = file_path.name.lower()
    if lower.endswith(".tar.gz"):
        return EXT_TO_PLATFORM[".tar.gz"]
    return EXT_TO_PLATFORM.get(file_path.suffix.lower(), ("zip", file_path.suffix.lstrip(".").upper() or "Download"))


def run(cmd: list[str], cwd: Path = STORE_ROOT) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, cwd=cwd, check=True, text=True, capture_output=True)


def load_catalog() -> dict:
    with CATALOG_PATH.open("r", encoding="utf-8") as f:
        return json.load(f)


def save_catalog(catalog: dict) -> None:
    catalog.setdefault("store", {})["updatedAt"] = datetime.date.today().isoformat()
    with CATALOG_PATH.open("w", encoding="utf-8") as f:
        json.dump(catalog, f, indent=2, ensure_ascii=False)
        f.write("\n")


def copy_asset(src_path: str, app_id: str, target_stem: str) -> str:
    src = Path(src_path).expanduser().resolve()
    if not src.exists():
        raise FileNotFoundError(f"Image not found: {src}")
    dest_dir = STORE_ROOT / "assets" / "apps" / app_id
    dest_dir.mkdir(parents=True, exist_ok=True)
    ext = src.suffix.lower() or ".png"
    dest = dest_dir / f"{target_stem}{ext}"
    if src != dest.resolve():
        shutil.copy2(src, dest)
    return f"assets/apps/{app_id}/{dest.name}"


def ensure_release_and_upload(repo: str, tag: str, app_name: str, version: str, notes: str, file_path: Path) -> str:
    """Create GitHub Release if needed and upload asset (replacing same-named asset if updating)."""
    check = subprocess.run(
        ["gh", "release", "view", tag, "-R", repo, "--json", "tagName"],
        cwd=STORE_ROOT,
        text=True,
        capture_output=True,
    )
    if check.returncode != 0:
        run(
            [
                "gh",
                "release",
                "create",
                tag,
                str(file_path),
                "-R",
                repo,
                "--title",
                f"{app_name} v{version}",
                "--notes",
                notes or f"Release {app_name} v{version} on M APP BUILDER STORE.",
            ]
        )
    else:
        run(["gh", "release", "upload", tag, str(file_path), "--clobber", "-R", repo])

    return f"https://github.com/{repo}/releases/download/{tag}/{file_path.name}"


def commit_and_push(message: str) -> None:
    run(["git", "add", "-A"])
    status = run(["git", "status", "--porcelain"]).stdout.strip()
    if not status:
        print("No catalog or asset changes to commit.")
        return
    run(["git", "commit", "-m", message])
    run(["git", "push", "origin", "main"])


def main() -> int:
    parser = argparse.ArgumentParser(description="Publish an app to M APP BUILDER STORE.")
    parser.add_argument("--id", help="App slug ID (auto-generated from --name if omitted)")
    parser.add_argument("--name", help="Display name of the app")
    parser.add_argument("--tagline", help="Short one-line tagline")
    parser.add_argument("--description", help="Full app description")
    parser.add_argument("--category", default="Apps", help="Category (Apps, Communication, Games, Tools, Productivity, AI & Media, Utilities, Web Apps, Projects, Upcoming)")
    parser.add_argument("--developer", default="M NETWORKS GLOBAL-M APP PRODUCTIONS", help="Developer/publisher name")
    parser.add_argument("--version", default="1.0.0", help="App version string")
    parser.add_argument("--whats-new", default="Initial release on M APP BUILDER STORE.", help="Release notes / changelog")
    parser.add_argument("--file", help="Path to build artifact (APK, EXE, DMG, AppImage, ZIP, etc.)")
    parser.add_argument("--download-url", help="Direct external download link (e.g. APK link hosted elsewhere)")
    parser.add_argument("--size", help="Optional display size when using --download-url (e.g. '18.4 MB')")
    parser.add_argument("--web-url", help="Live URL for a Web App listing")
    parser.add_argument("--project-url", help="URL for a Project listing (repo, demo, docs, or release page)")
    parser.add_argument("--upcoming", action="store_true", help="List as Upcoming / Coming soon (no download required)")
    parser.add_argument("--keep-in-upcoming", action="store_true", help="Keep listing visible in Upcoming tab even after launch")
    parser.add_argument("--launched", action="store_true", help="Mark a previously upcoming app as Launched (shows 'This app is launched!' banner)")
    parser.add_argument("--launch-note", help="Optional custom message shown in the Launched banner")
    parser.add_argument("--in-progress", action="store_true", help="Mark app as In Progress / Under Development")
    parser.add_argument("--status-note", help="Optional custom warning message shown in the In Progress banner")
    parser.add_argument("--release-date", help="Optional release or target date (YYYY-MM-DD)")
    parser.add_argument("--platform", help="Override platform type (android, windows, macos, linux, web, project, upcoming, zip)")
    parser.add_argument("--platform-label", help="Override platform button label")
    parser.add_argument("--icon", help="Path or URL to square app icon image")
    parser.add_argument("--banner", help="Path or URL to 16:9 featured banner image")
    parser.add_argument("--screenshot", action="append", default=[], help="Path or URL to screenshot image (repeatable)")
    parser.add_argument("--tags", help="Comma-separated tags")
    parser.add_argument("--feature", action="append", default=[], help="Feature bullet item (repeatable)")
    parser.add_argument("--requirements", default="", help="System requirements")
    parser.add_argument("--license", default="Free", help="License label")
    parser.add_argument("--source-url", default="", help="Optional public source/repo URL")
    parser.add_argument("--featured", action="store_true", help="Mark app as Featured")
    parser.add_argument("--replace-platforms", action="store_true", help="Replace existing platforms instead of merging")
    parser.add_argument("--remove", action="store_true", help="Remove app by --id from catalog")
    parser.add_argument("--no-push", action="store_true", help="Update catalog locally without uploading release or pushing git")
    args = parser.parse_args()

    catalog = load_catalog()
    repo = catalog.get("store", {}).get("repo", DEFAULT_REPO)
    apps: list[dict] = catalog.setdefault("apps", [])

    if args.remove:
        if not args.id:
            print("Error: --remove requires --id", file=sys.stderr)
            return 1
        before = len(apps)
        catalog["apps"] = [a for a in apps if a.get("id") != args.id]
        if len(catalog["apps"]) == before:
            print(f"App '{args.id}' not found in catalog.", file=sys.stderr)
            return 1
        save_catalog(catalog)
        if not args.no_push:
            commit_and_push(f"chore(store): remove {args.id}")
        print(f"Removed '{args.id}' from M APP BUILDER STORE.")
        return 0

    if not args.name and not args.id:
        print("Error: --name is required when publishing an app.", file=sys.stderr)
        return 1

    app_id = args.id or slugify(args.name)
    existing = next((a for a in apps if a.get("id") == app_id), None)

    app_name = args.name or (existing.get("name") if existing else app_id)
    version = args.version or (existing.get("version") if existing else "1.0.0")
    tag = f"{app_id}-v{version}"
    today = datetime.date.today().isoformat()

    new_platform = None
    release_tag = existing.get("releaseTag") if existing else None

    def resolve_image(val: str, stem: str) -> str:
        if val.startswith(("http://", "https://")):
            return val
        return copy_asset(val, app_id, stem)

    if args.file:
        file_path = Path(args.file).expanduser().resolve()
        if not file_path.exists():
            print(f"Error: Build file not found: {file_path}", file=sys.stderr)
            return 1
        detected_type, detected_label = detect_platform(file_path)
        plat_type = args.platform or detected_type
        plat_label = args.platform_label or detected_label
        size_str = format_size(file_path.stat().st_size)
        checksum = sha256_file(file_path)
        download_url = f"https://github.com/{repo}/releases/download/{tag}/{file_path.name}"

        if not args.no_push:
            print(f"Uploading {file_path.name} ({size_str}) to release {tag} on {repo}...")
            try:
                download_url = ensure_release_and_upload(repo, tag, app_name, version, args.whats_new, file_path)
                release_tag = tag
                asset_name = file_path.name
            except subprocess.CalledProcessError as exc:
                err_text = (exc.stderr or exc.stdout or str(exc)).strip()
                if file_path.stat().st_size <= 95 * 1024 * 1024:
                    print(f"Warning: GitHub Releases upload failed ({err_text}). Falling back to downloads/ on GitHub Pages.")
                    dl_dir = STORE_ROOT / "downloads"
                    dl_dir.mkdir(parents=True, exist_ok=True)
                    dest = dl_dir / file_path.name
                    shutil.copy2(file_path, dest)
                    base_url = catalog.get("store", {}).get("storeUrl", "https://mustfaarish39-creator.github.io/mbuilderappstore/").rstrip("/")
                    download_url = f"{base_url}/downloads/{file_path.name}"
                    release_tag = None
                    asset_name = None
                else:
                    raise
        else:
            release_tag = tag
            asset_name = file_path.name

        new_platform = {
            "type": plat_type,
            "label": plat_label,
            "filename": file_path.name,
            "url": download_url,
            "size": size_str,
            "sha256": checksum,
            "assetName": asset_name,
            "releaseTag": release_tag,
        }
    elif args.download_url:
        lower_url = args.download_url.lower()
        detected_type, detected_label = ("android", "Android APK") if ".apk" in lower_url else ("zip", "Download")
        for ext, pair in EXT_TO_PLATFORM.items():
            if ext in lower_url:
                detected_type, detected_label = pair
                break
        plat_type = args.platform or detected_type
        plat_label = args.platform_label or detected_label
        filename = args.download_url.rstrip("/").split("/")[-1].split("?")[0] or plat_label
        new_platform = {
            "type": plat_type,
            "label": plat_label,
            "filename": filename,
            "url": args.download_url,
            "size": args.size or "Free",
            "sha256": None,
            "assetName": None,
        }
    elif args.web_url:
        new_platform = {
            "type": "web",
            "label": args.platform_label or "Web App",
            "filename": "Web App",
            "url": args.web_url,
            "size": args.size or "Web App",
            "sha256": None,
            "assetName": None,
        }
    elif args.project_url:
        new_platform = {
            "type": "project",
            "label": args.platform_label or "View Project",
            "filename": "Project",
            "url": args.project_url,
            "size": args.size or "Project",
            "sha256": None,
            "assetName": None,
        }
        if args.category == "Apps" and not existing:
            args.category = "Projects"
    elif args.upcoming or args.category == "Upcoming":
        new_platform = {
            "type": "upcoming",
            "label": args.platform_label or "Coming soon",
            "filename": "Upcoming",
            "url": args.web_url or args.project_url or "#",
            "size": args.size or "Coming soon",
            "sha256": None,
            "assetName": None,
        }
        if args.category == "Apps" and not existing:
            args.category = "Upcoming"

    icon_rel = resolve_image(args.icon, "icon") if args.icon else (existing.get("icon") if existing else "assets/logo-512.png")
    banner_rel = resolve_image(args.banner, "banner") if args.banner else (existing.get("banner") if existing else None)
    screenshots_rel = (
        [resolve_image(s, f"shot-{i+1}") for i, s in enumerate(args.screenshot)]
        if args.screenshot
        else (existing.get("screenshots", []) if existing else [])
    )

    if existing and not args.replace_platforms:
        platforms = list(existing.get("platforms", []))
        if new_platform:
            replaced = False
            for idx, p in enumerate(platforms):
                if p.get("type") == new_platform["type"] and p.get("label") == new_platform["label"]:
                    platforms[idx] = new_platform
                    replaced = True
                    break
            if not replaced:
                platforms.append(new_platform)
    else:
        platforms = [new_platform] if new_platform else (existing.get("platforms", []) if existing else [])

    has_live_artifact = bool(args.file or args.download_url or args.web_url or args.project_url)
    keep_in_upcoming = bool(args.keep_in_upcoming or (existing and existing.get("keepInUpcoming")))
    is_launched = bool(
        args.launched
        or (keep_in_upcoming and has_live_artifact)
        or (existing and existing.get("launched") and not args.upcoming)
    )
    if is_launched:
        computed_status = "launched"
    elif args.in_progress:
        computed_status = "in-progress"
    elif args.upcoming or args.category == "Upcoming":
        computed_status = "upcoming"
    elif existing and existing.get("status") == "in-progress" and not args.launched and not args.upcoming:
        computed_status = "in-progress"
    else:
        computed_status = existing.get("status") if (existing and not has_live_artifact) else "live"

    status_note = args.status_note if args.status_note is not None else (existing.get("statusNote", "") if existing else "")

    entry = {
        "id": app_id,
        "name": app_name,
        "tagline": args.tagline or (existing.get("tagline") if existing else app_name),
        "description": args.description or (existing.get("description") if existing else (args.tagline or app_name)),
        "developer": args.developer or (existing.get("developer") if existing else "M NETWORKS GLOBAL-M APP PRODUCTIONS"),
        "category": args.category or (existing.get("category") if existing else "Apps"),
        "status": computed_status,
        "statusNote": status_note,
        "keepInUpcoming": keep_in_upcoming,
        "launched": is_launched,
        "launchNote": args.launch_note or (existing.get("launchNote", "") if existing else ""),
        "tags": [t.strip() for t in args.tags.split(",") if t.strip()] if args.tags else (existing.get("tags", []) if existing else []),
        "featured": args.featured or (existing.get("featured", False) if existing else False),
        "featuredOrder": existing.get("featuredOrder", len(apps) + 1) if existing else len(apps) + 1,
        "icon": icon_rel,
        "banner": banner_rel,
        "screenshots": screenshots_rel,
        "version": version,
        "size": new_platform["size"] if new_platform else (existing.get("size", "Free") if existing else "Free"),
        "releaseDate": args.release_date or today,
        "whatsNew": args.whats_new,
        "releaseTag": release_tag,
        "downloads": existing.get("downloads", 0) if existing else 0,
        "features": args.feature if args.feature else (existing.get("features", []) if existing else []),
        "requirements": args.requirements or (existing.get("requirements", "") if existing else ""),
        "license": args.license or (existing.get("license", "Free") if existing else "Free"),
        "sourceUrl": args.source_url or (existing.get("sourceUrl", "") if existing else ""),
        "platforms": platforms,
    }

    if existing:
        idx = apps.index(existing)
        apps[idx] = entry
        action = "Updated"
    else:
        apps.insert(0, entry)
        action = "Published"

    save_catalog(catalog)

    if not args.no_push:
        commit_and_push(f"release({app_id}): publish {app_name} v{version}")

    store_url = catalog.get("store", {}).get("storeUrl", f"https://mustfaarish39-creator.github.io/mbuilderappstore/")
    print(f"{action} {app_name} v{version}!")
    print(f"Store link: {store_url}#app/{app_id}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
