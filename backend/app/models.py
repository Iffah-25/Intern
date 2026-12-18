from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


class ResearchProject(Base):
    __tablename__ = "research_projects"

    id = Column(String(64), primary_key=True, default=lambda: new_id("proj"))
    name = Column(String(255), nullable=False)
    client = Column(String(255), nullable=False, default="Internal")
    sector = Column(String(255), nullable=False, default="General Market Research")
    description = Column(Text, nullable=False, default="")
    status = Column(String(40), nullable=False, default="Active")
    is_demo_workspace = Column(Boolean, nullable=False, default=False)
    template_id = Column(String(80), nullable=True)
    target_total_records = Column(Integer, nullable=False, default=50)
    categories = Column(JSON, nullable=False, default=list)
    locations = Column(JSON, nullable=False, default=list)
    fields = Column(JSON, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    documents = relationship(
        "ProjectDocument",
        back_populates="project",
        cascade="all, delete-orphan",
        order_by="desc(ProjectDocument.uploaded_at)",
    )
    records = relationship(
        "ResearchRecord",
        back_populates="project",
        cascade="all, delete-orphan",
    )
    jobs = relationship(
        "ResearchJob",
        back_populates="project",
        cascade="all, delete-orphan",
        order_by="desc(ResearchJob.created_at)",
    )


class ProjectDocument(Base):
    __tablename__ = "project_documents"

    id = Column(String(64), primary_key=True, default=lambda: new_id("doc"))
    project_id = Column(String(64), ForeignKey("research_projects.id", ondelete="CASCADE"), nullable=False)
    file_name = Column(String(255), nullable=False)
    file_size_bytes = Column(Integer, nullable=False, default=0)
    mime_type = Column(String(120), nullable=False, default="application/pdf")
    page_count = Column(Integer, nullable=True)
    parsing_status = Column(String(64), nullable=False, default="Parsed")
    extracted_text = Column(Text, nullable=False, default="")
    parsed_summary = Column(JSON, nullable=True)
    notes = Column(Text, nullable=False, default="")
    uploaded_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    project = relationship("ResearchProject", back_populates="documents")


class ResearchRecord(Base):
    __tablename__ = "research_records"
    __table_args__ = (UniqueConstraint("project_id", "display_code", name="uq_proj_display_code"),)

    id = Column(String(64), primary_key=True, default=lambda: new_id("rec"))
    project_id = Column(String(64), ForeignKey("research_projects.id", ondelete="CASCADE"), nullable=False, index=True)
    display_code = Column(String(64), nullable=False)
    is_demo = Column(Boolean, nullable=False, default=False)
    tags = Column(JSON, nullable=False, default=list)
    notes = Column(Text, nullable=False, default="")
    duplicate_dismissed_with = Column(JSON, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    project = relationship("ResearchProject", back_populates="records")
    field_rows = relationship(
        "RecordField",
        back_populates="record",
        cascade="all, delete-orphan",
    )


class RecordField(Base):
    __tablename__ = "record_fields"
    __table_args__ = (UniqueConstraint("record_id", "field_key", name="uq_record_field_key"),)

    id = Column(String(64), primary_key=True, default=lambda: new_id("fld"))
    record_id = Column(String(64), ForeignKey("research_records.id", ondelete="CASCADE"), nullable=False, index=True)
    field_key = Column(String(80), nullable=False, index=True)
    value = Column(Text, nullable=False, default="")
    source_url = Column(Text, nullable=False, default="")
    supporting_evidence = Column(Text, nullable=False, default="")
    # Canonical statuses: VERIFIED | NEEDS_REVIEW | CONFLICTING_EVIDENCE | NOT_FOUND
    status = Column(String(32), nullable=False, default="NOT_FOUND", index=True)
    last_checked_at = Column(DateTime(timezone=True), nullable=True)
    is_demo_fixture = Column(Boolean, nullable=False, default=False)
    is_ai_generated_only = Column(Boolean, nullable=False, default=False)
    source_confirmed_by_reviewer = Column(Boolean, nullable=False, default=False)
    conflicting_candidates = Column(JSON, nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    record = relationship("ResearchRecord", back_populates="field_rows")
    history = relationship(
        "FieldAuditHistory",
        back_populates="record_field",
        cascade="all, delete-orphan",
        order_by="desc(FieldAuditHistory.timestamp)",
    )


class FieldAuditHistory(Base):
    __tablename__ = "field_audit_history"

    id = Column(String(64), primary_key=True, default=lambda: new_id("hist"))
    record_field_id = Column(String(64), ForeignKey("record_fields.id", ondelete="CASCADE"), nullable=False, index=True)
    timestamp = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    actor = Column(String(120), nullable=False, default="System")
    action = Column(String(48), nullable=False, default="extracted")
    previous_value = Column(Text, nullable=True)
    new_value = Column(Text, nullable=True)
    previous_status = Column(String(32), nullable=True)
    new_status = Column(String(32), nullable=True)
    note = Column(Text, nullable=True)

    record_field = relationship("RecordField", back_populates="history")


class ResearchJob(Base):
    __tablename__ = "research_jobs"

    id = Column(String(64), primary_key=True, default=lambda: new_id("job"))
    project_id = Column(String(64), ForeignKey("research_projects.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    # Status: DRAFT | QUEUED | RUNNING | PAUSED | COMPLETED | COMPLETED_WITH_ERRORS | FAILED | CANCELLED | CONFIG_REQUIRED
    status = Column(String(40), nullable=False, default="DRAFT", index=True)
    categories = Column(JSON, nullable=False, default=list)
    cities = Column(JSON, nullable=False, default=list)
    target_count = Column(Integer, nullable=False, default=20)
    batch_size = Column(Integer, nullable=False, default=5)
    search_provider = Column(String(40), nullable=False, default="tavily")
    llm_enabled = Column(Boolean, nullable=False, default=False)
    total_tasks = Column(Integer, nullable=False, default=0)
    completed_tasks = Column(Integer, nullable=False, default=0)
    failed_tasks = Column(Integer, nullable=False, default=0)
    records_discovered = Column(Integer, nullable=False, default=0)
    records_verified = Column(Integer, nullable=False, default=0)
    records_needs_review = Column(Integer, nullable=False, default=0)
    duplicate_warnings = Column(Integer, nullable=False, default=0)
    error_message = Column(Text, nullable=True)
    task_log = Column(JSON, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    project = relationship("ResearchProject", back_populates="jobs")
    tasks = relationship(
        "JobTask",
        back_populates="job",
        cascade="all, delete-orphan",
        order_by="JobTask.sequence_index",
    )


class JobTask(Base):
    __tablename__ = "job_tasks"

    id = Column(String(64), primary_key=True, default=lambda: new_id("task"))
    job_id = Column(String(64), ForeignKey("research_jobs.id", ondelete="CASCADE"), nullable=False, index=True)
    sequence_index = Column(Integer, nullable=False, default=0)
    category = Column(String(120), nullable=False)
    city = Column(String(120), nullable=False)
    state = Column(String(120), nullable=False, default="")
    query = Column(Text, nullable=False)
    target_for_task = Column(Integer, nullable=False, default=5)
    # PENDING | RUNNING | COMPLETED | FAILED | PAUSED
    status = Column(String(32), nullable=False, default="PENDING")
    attempts = Column(Integer, nullable=False, default=0)
    urls_found = Column(Integer, nullable=False, default=0)
    records_created = Column(Integer, nullable=False, default=0)
    error_message = Column(Text, nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    job = relationship("ResearchJob", back_populates="tasks")


class ActivityEvent(Base):
    __tablename__ = "activity_events"

    id = Column(String(64), primary_key=True, default=lambda: new_id("act"))
    project_id = Column(String(64), nullable=True, index=True)
    timestamp = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    type = Column(String(48), nullable=False)
    title = Column(String(255), nullable=False)
    detail = Column(Text, nullable=False, default="")
    actor = Column(String(120), nullable=False, default="System")
    is_demo = Column(Boolean, nullable=False, default=False)
