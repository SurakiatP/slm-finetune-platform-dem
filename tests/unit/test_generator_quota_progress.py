from ai_engine.data_gen.generator import _quota_progress


def test_quota_progress_shows_starving_bucket():
    assert (
        _quota_progress({"billing": 45, "general": 0}, {"billing": 45, "general": 45}, 45, 200)
        == "45/200 [billing=45/45 general=0/45]"
    )


def test_quota_progress_without_quota_qa_flow():
    assert _quota_progress({}, {}, 7, 50) == "7/50"
