from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


class GoogleAuthRequest(BaseModel):
    id_token: str = Field(
        ..., description="Google ID Token issued by Google Sign-In"
    )
    portal: Literal["student", "faculty"] = "student"


class DemoFacultyLoginRequest(BaseModel):
    reset_onboarding: bool = False


class FacultyProfileOut(BaseModel):
    user_id: UUID
    access_level: int
    requested_level: int | None = None
    faculty_category: str
    designation: str | None = None
    school: str | None = None
    department: str | None = None
    employee_id: str | None = None
    office_location: str | None = None
    level_updated_by: UUID | None = None
    level_updated_at: datetime | None = None
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class UserOut(BaseModel):
    id: UUID
    google_sub: str
    email: str
    full_name: str
    avatar_url: str | None = None
    role: str
    account_type: str = "student"
    access_level: int = 0
    college_id: str | None = None
    program: str | None = None
    department: str | None = None
    academic_year: str | None = None
    semester: str | None = None
    division: str | None = None
    bio: str | None = None
    dm_enabled: bool
    hide_notification_previews: bool = False
    silence_student_notifications_after_hours: bool = False
    is_profile_complete: bool
    created_at: datetime
    updated_at: datetime
    faculty_profile: FacultyProfileOut | None = None

    model_config = ConfigDict(from_attributes=True)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    is_profile_complete: bool
    user: UserOut


class OnboardingRequest(BaseModel):
    college_id: str | None = Field(
        default=None,
        max_length=50,
        description="PRN for students or Employee ID for staff",
    )
    program: str | None = Field(
        default=None,
        max_length=128,
        description="Academic Program (e.g. B.Tech Computer Science & Engineering)",
    )
    department: str | None = Field(
        default=None,
        max_length=128,
        description="Department / School name",
    )
    academic_year: str | None = Field(
        default=None,
        max_length=50,
        description="Academic Year (e.g. First Year, Second Year)",
    )
    semester: str | None = Field(
        default=None,
        max_length=50,
        description="Current Semester (e.g. Semester 1)",
    )
    division: str | None = Field(
        default=None, max_length=30, description="Division/Section"
    )
    bio: str | None = Field(
        default=None, max_length=280, description="Personal bio"
    )
    dm_enabled: bool | None = Field(
        default=None, description="Whether direct messaging is enabled"
    )
    silence_student_notifications_after_hours: bool | None = Field(
        default=None,
        description="Silence student push notifications outside Mon–Fri 9 AM–5 PM IST",
    )
    faculty_category: Literal["teaching", "non_teaching", "leadership"] | None = Field(
        default=None, description="Faculty category"
    )
    designation: str | None = Field(
        default=None, max_length=128, description="Faculty designation"
    )
    school: str | None = Field(
        default=None, max_length=128, description="Faculty school"
    )
    employee_id: str | None = Field(
        default=None, max_length=50, description="Faculty employee ID"
    )
    office_location: str | None = Field(
        default=None, max_length=128, description="Faculty office or cabin location"
    )
    requested_level: int | None = Field(
        default=None, description="Self-selected requested access level (0-3)"
    )


class FacultyLevelUpdateRequest(BaseModel):
    user_id: UUID
    access_level: int
