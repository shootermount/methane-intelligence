"""Database tables. All timestamps are stored as naive UTC."""
from datetime import datetime

from sqlalchemy import Boolean, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


class Company(Base):
    __tablename__ = "companies"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    industry: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime]


class Facility(Base):
    __tablename__ = "facilities"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id"))
    name: Mapped[str] = mapped_column(String(200))
    latitude: Mapped[float]
    longitude: Mapped[float]
    facility_type: Mapped[str] = mapped_column(String(100))


class Equipment(Base):
    """A unit that can leak."""
    __tablename__ = "equipment"
    id: Mapped[int] = mapped_column(primary_key=True)
    facility_id: Mapped[int] = mapped_column(ForeignKey("facilities.id"))
    code: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    equipment_type: Mapped[str] = mapped_column(String(100))
    latitude: Mapped[float]
    longitude: Mapped[float]
    hazard: Mapped[float]  # 0..1, assumed hazard class
    criticality: Mapped[float]  # 0..1, assumed importance for production
    typical_repair_cost: Mapped[float]  # $, assumed


class Sensor(Base):
    __tablename__ = "sensors"
    id: Mapped[int] = mapped_column(primary_key=True)
    facility_id: Mapped[int] = mapped_column(ForeignKey("facilities.id"))
    name: Mapped[str] = mapped_column(String(20), unique=True)
    latitude: Mapped[float]
    longitude: Mapped[float]
    height: Mapped[float]  # m above ground


class SensorReading(Base):
    __tablename__ = "sensor_readings"
    __table_args__ = (UniqueConstraint("sensor_id", "recorded_at"), Index("ix_reading_time", "recorded_at"))
    id: Mapped[int] = mapped_column(primary_key=True)
    sensor_id: Mapped[int] = mapped_column(ForeignKey("sensors.id"))
    recorded_at: Mapped[datetime]
    methane: Mapped[float]  # ppm
    wind_speed: Mapped[float | None]  # m/s, only some sensors measure wind
    wind_direction: Mapped[float | None]  # degrees the wind blows from
    source: Mapped[str] = mapped_column(String(20), default="recorded")  # recorded | csv


class LeakEvent(Base):
    __tablename__ = "leak_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    facility_id: Mapped[int] = mapped_column(ForeignKey("facilities.id"))
    equipment_id: Mapped[int] = mapped_column(ForeignKey("equipment.id"))
    detection_source: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(30), default="Detected")
    detected_at: Mapped[datetime]
    ended_at: Mapped[datetime]
    active: Mapped[bool] = mapped_column(Boolean)
    reason: Mapped[str] = mapped_column(Text)
    confidence_level: Mapped[float]
    peak_ppm: Mapped[float]  # above background
    estimated_emission_rate: Mapped[float]  # kg/h
    duration_h: Mapped[float]
    repeat_of_id: Mapped[int | None] = mapped_column(ForeignKey("leak_events.id"))
    financial_loss: Mapped[float] = mapped_column(Float, default=0)
    loss_min: Mapped[float] = mapped_column(Float, default=0)
    loss_max: Mapped[float] = mapped_column(Float, default=0)
    loss_forecast: Mapped[float] = mapped_column(Float, default=0)  # if left unrepaired over the forecast horizon
    priority_score: Mapped[float] = mapped_column(Float, default=0)
    priority: Mapped[str] = mapped_column(String(10), default="Low")

    equipment: Mapped[Equipment] = relationship()
    task: Mapped["MaintenanceTask | None"] = relationship(back_populates="event", uselist=False)
    history: Mapped[list["EventHistory"]] = relationship(order_by="EventHistory.id")


class MaintenanceTask(Base):
    __tablename__ = "maintenance_tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    leak_event_id: Mapped[int] = mapped_column(ForeignKey("leak_events.id"), unique=True)
    assigned_to: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text)
    repair_cost: Mapped[float]
    planned_date: Mapped[datetime]
    completed_date: Mapped[datetime | None]
    created_at: Mapped[datetime]
    event: Mapped[LeakEvent] = relationship(back_populates="task")


class EventHistory(Base):
    __tablename__ = "event_history"
    id: Mapped[int] = mapped_column(primary_key=True)
    leak_event_id: Mapped[int] = mapped_column(ForeignKey("leak_events.id"))
    at: Mapped[datetime]
    actor: Mapped[str] = mapped_column(String(40))
    kind: Mapped[str] = mapped_column(String(20))  # status | comment | task
    status: Mapped[str | None] = mapped_column(String(30))
    text: Mapped[str] = mapped_column(Text, default="")


class VerificationRecord(Base):
    __tablename__ = "verification_records"
    id: Mapped[int] = mapped_column(primary_key=True)
    leak_event_id: Mapped[int] = mapped_column(ForeignKey("leak_events.id"), unique=True)
    measurement_before: Mapped[float]  # kg/h
    measurement_after: Mapped[float]  # kg/h
    readings_after: Mapped[int] = mapped_column(Integer)
    estimated_saved_gas: Mapped[float]  # m³ over the forecast horizon
    estimated_financial_savings: Mapped[float]
    verification_date: Mapped[datetime]


class Setting(Base):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[float]
