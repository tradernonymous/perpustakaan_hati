"""Draft version history: a revision per content change, restore, pruning, migration."""
import sqlite3

from test_app import login, make_app

HTML = {"Accept": "text/html"}


def html_post(client, url, **data):
    return client.post(url, data=data, headers=HTML, follow_redirects=False)


def make_draft(client, post="Original note"):
    return client.app.state.store.save_drafts(
        [{"kind": "threads_post", "title": "Tenang", "content": {"post": post}}],
        [],
    )[0]


def test_edit_status_and_schedule_each_write_a_revision(tmp_path):
    client = make_app(tmp_path)
    login(client)
    store = client.app.state.store
    did = make_draft(client)["id"]
    assert [r["source"] for r in store.list_draft_revisions(did)] == ["create"]

    assert html_post(client, f"/content/drafts/{did}/edit", title="Tenang", post="Edited note").status_code == 303
    revs = store.list_draft_revisions(did)
    assert [r["source"] for r in revs] == ["edit", "create"]
    assert "content" in revs[0]["changed_fields"]
    assert store.get_draft(did)["content"]["post"] == "Edited note"

    assert html_post(client, f"/content/drafts/{did}/status", status="approved").status_code == 303
    revs = store.list_draft_revisions(did)
    assert revs[0]["source"] == "status"
    assert revs[0]["changed_fields"] == "status draft → approved"

    assert html_post(client, f"/content/drafts/{did}/schedule", scheduled_at="2027-01-05T09:00").status_code == 303
    revs = store.list_draft_revisions(did)
    assert revs[0]["source"] == "schedule"
    assert "status approved → scheduled" in revs[0]["changed_fields"]


def test_restore_writes_a_new_revision_and_content_returns(tmp_path):
    client = make_app(tmp_path)
    store = client.app.state.store
    did = make_draft(client, post="First wording")["id"]
    store.update_draft_content(did, content={"post": "Second wording"})
    assert store.get_draft(did)["content"]["post"] == "Second wording"

    restored = store.restore_draft_revision(did, 1)
    assert restored["revision"] == 3
    assert restored["restored_from"] == 1
    assert store.get_draft(did)["content"]["post"] == "First wording"
    assert [r["revision"] for r in store.list_draft_revisions(did)] == [3, 2, 1]
    # Restoring a missing revision is refused rather than rewriting history.
    assert store.restore_draft_revision(did, 99) is None


def test_restore_route_requires_sign_in_and_round_trips(tmp_path):
    client = make_app(tmp_path)
    did = make_draft(client, post="Original")["id"]
    assert client.get(f"/content/drafts/{did}/revisions").status_code == 401
    assert client.post(f"/content/drafts/{did}/revisions/1/restore", headers=HTML, follow_redirects=False).status_code == 401

    login(client)
    html_post(client, f"/content/drafts/{did}/edit", title="Tenang", post="Rewritten")
    body = client.get(f"/content/drafts/{did}/revisions").json()
    assert body["id"] == did
    assert [r["revision"] for r in body["revisions"]] == [2, 1]

    response = client.post(f"/content/drafts/{did}/revisions/1/restore", headers=HTML, follow_redirects=False)
    assert response.status_code == 303
    assert response.headers["location"] == "/?view=library&notice=Restored+revision+1"
    assert client.app.state.store.get_draft(did)["content"]["post"] == "Original"

    missing = client.post(f"/content/drafts/{did}/revisions/42/restore", headers=HTML, follow_redirects=False)
    assert missing.status_code == 303
    assert "err=" in missing.headers["location"]


def test_library_page_shows_version_history_with_restore_actions(tmp_path):
    client = make_app(tmp_path)
    login(client)
    did = make_draft(client)["id"]
    html_post(client, f"/content/drafts/{did}/edit", title="Tenang", post="Edited note")
    page = client.get("/?view=library")
    assert "Version history (2)" in page.text
    assert f'action="/content/drafts/{did}/revisions/1/restore"' in page.text
    # The newest revision mirrors the draft itself, so it is not restorable.
    assert f'action="/content/drafts/{did}/revisions/2/restore"' not in page.text


def test_history_is_pruned_to_fifty_revisions(tmp_path):
    client = make_app(tmp_path)
    store = client.app.state.store
    did = make_draft(client)["id"]
    for index in range(60):
        store.update_draft_content(did, content={"post": f"Version {index}"})
    with sqlite3.connect(store.db_path) as db:
        total = db.execute("SELECT COUNT(*) FROM draft_revisions WHERE draft_id = ?", (did,)).fetchone()[0]
    assert total == 50
    revs = store.list_draft_revisions(did)
    assert revs[0]["revision"] == 61  # newest kept, oldest pruned


def test_existing_database_migrates_and_gains_a_baseline_revision(tmp_path):
    client = make_app(tmp_path)
    store = client.app.state.store
    did = make_draft(client, post="Before version history")["id"]
    # Simulate a database from before draft_revisions existed.
    with sqlite3.connect(store.db_path) as db:
        db.execute("DROP TABLE draft_revisions")

    store.init_schema()  # startup migration path

    revs = store.list_draft_revisions(did)
    assert len(revs) == 1
    assert revs[0]["revision"] == 1
    assert revs[0]["source"] == "baseline"
    assert revs[0]["changed_fields"] == "baseline snapshot"
    # Idempotent: a second startup does not duplicate the baseline.
    store.init_schema()
    assert len(store.list_draft_revisions(did)) == 1