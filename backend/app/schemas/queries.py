"""Pydantic schemas for query endpoints and admin anomaly updates."""

from typing import Literal

from pydantic import BaseModel, ConfigDict


class UpdateAnomalyStatusRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["OPEN", "REVIEWED", "DISMISSED"]
