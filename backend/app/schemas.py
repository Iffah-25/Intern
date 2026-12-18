from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field

CanonicalStatus = Literal[
    "VERIFIED",
    "NEEDS_REVIEW",
    "CONFLICTING_EVIDENCE",
    "NOT_FOUND",
]


class CategoryDef(BaseModel):
    id: str
    name: str
    description: Optional[str] = None
    targetCount: Optional[int] = None


class LocationDef(BaseModel):
    id: str
    city: str
    state: str = ""
    priority: int = 1
    targetCount: int = 20


class FieldDef(BaseModel):
    key: str
    label: str
    type: str = "text"
    required: bool = False
    verificationRequired: bool = True
    options: Optional[list[str]] = None
    description: Optional[str] = None
    nonInferrableNote: Optional[str] = None
    width: Optional[int] = None


class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    client: str = "Internal"
    sector: str = "General Market Research"
    description: str = ""
    status: str = "Active"
    isDemoWorkspace: bool = False
    templateId: Optional[str] = None
    targetTotalRecords: int = Field(default=50, ge=1, le=50000)
    categories: list[CategoryDef] = Field(default_factory=list)
    locations: list[LocationDef] = Field(default_factory=list)
    fields: list[FieldDef] = Field(default_factory=list)


class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    client: Optional[str] = None
    sector: Optional[str] = None
    description: Optional[str] = None
    status: Optional[str] = None
    targetTotalRecords: Optional[int] = Field(default=None, ge=1, le=50000)
    categories: Optional[list[CategoryDef]] = None
    locations: Optional[list[LocationDef]] = None
    fields: Optional[list[FieldDef]] = None


class RecordFieldInput(BaseModel):
    value: str = ""
    sourceUrl: str = ""
    supportingEvidence: str = ""
    status: CanonicalStatus = "NOT_FOUND"
    isDemoFixture: bool = False
    isAiGeneratedOnly: bool = False
    sourceConfirmedByReviewer: bool = False


class RecordCreate(BaseModel):
    displayCode: Optional[str] = None
    isDemo: bool = False
    tags: list[str] = Field(default_factory=list)
    notes: str = ""
    fields: dict[str, RecordFieldInput] = Field(default_factory=dict)


class RecordUpdate(BaseModel):
    notes: Optional[str] = None
    tags: Optional[list[str]] = None


class FieldVerificationUpdate(BaseModel):
    value: str = ""
    sourceUrl: str = ""
    supportingEvidence: str = ""
    status: CanonicalStatus
    sourceConfirmedByReviewer: bool = False
    note: Optional[str] = None
    actor: str = "Reviewer"


class DuplicateMergeRequest(BaseModel):
    keepId: str
    removeId: str
    selectedFieldSources: dict[str, Literal["A", "B"]] = Field(default_factory=dict)


class DuplicateDismissRequest(BaseModel):
    recordAId: str
    recordBId: str


class JobCreateRequest(BaseModel):
    title: Optional[str] = None
    categories: list[str] = Field(default_factory=list)
    cities: list[str] = Field(default_factory=list)
    targetCount: int = Field(default=20, ge=1, le=1000)
    batchSize: int = Field(default=5, ge=1, le=20)
    autoStart: bool = True
