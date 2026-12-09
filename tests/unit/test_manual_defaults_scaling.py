"""DEF-031 (UAT-TRN-012): custom-mode defaults must not starve small datasets.

Defaults (3 epochs, batch 2 x grad_accum 8) give a 40-row dataset 9 optimizer
steps in total, and the run scored 0% while HPO scored 60%. Only fields the
user left unset are scaled; numbers are provisional until ML confirms them
(plan B5 step 4).
"""

from __future__ import annotations

import inspect

from api.schemas.training import ManualTrainingConfig
from api.services import training_service
from api.services.training_service import scale_manual_defaults


def test_small_dataset_gets_more_steps() -> None:
    cfg = scale_manual_defaults(ManualTrainingConfig(), 40)
    assert cfg.gradient_accumulation_steps == 4
    assert cfg.num_train_epochs == 12  # 40 / (2*4) = 5 steps/epoch, 60 / 5 = 12


def test_large_dataset_keeps_defaults() -> None:
    cfg = scale_manual_defaults(ManualTrainingConfig(), 5000)
    assert cfg.num_train_epochs == 3
    assert cfg.gradient_accumulation_steps == 8


def test_user_choice_is_kept() -> None:
    cfg = scale_manual_defaults(ManualTrainingConfig(num_train_epochs=2), 40)
    assert cfg.num_train_epochs == 2
    assert cfg.gradient_accumulation_steps == 4


def test_epochs_capped_at_schema_max() -> None:
    cfg = scale_manual_defaults(ManualTrainingConfig(), 5)
    assert cfg.num_train_epochs == 20


def test_explicit_grad_accum_drives_epoch_math() -> None:
    cfg = scale_manual_defaults(ManualTrainingConfig(gradient_accumulation_steps=16), 64)
    assert cfg.gradient_accumulation_steps == 16
    assert cfg.num_train_epochs == 20  # 64 / 32 = 2 steps/epoch -> 30, capped


def test_scaled_values_count_as_set_so_the_config_round_trips() -> None:
    """Stored in config_json, re-read by the worker: must not scale twice."""
    cfg = scale_manual_defaults(ManualTrainingConfig(), 40)
    again = scale_manual_defaults(ManualTrainingConfig.model_validate(cfg.model_dump()), 40)
    assert again == cfg


def test_submit_scales_before_persisting() -> None:
    src = inspect.getsource(training_service.submit_manual_training_job)
    assert "scale_manual_defaults(" in src
    assert src.index("scale_manual_defaults(") < src.index("config_json=")
