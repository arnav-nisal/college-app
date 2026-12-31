from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user
from app.database import get_db
from app.models import FacultyProfile, User
from app.schemas import OnboardingRequest, UserOut

router = APIRouter()


@router.get("/me", response_model=UserOut)
async def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.patch("/me/onboarding", response_model=UserOut)
async def complete_onboarding(
    body: OnboardingRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if current_user.account_type == "faculty":
        if body.requested_level is not None and body.requested_level not in (0, 1, 2, 3):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="requested_level must be 0, 1, 2, or 3",
            )

        department = (
            body.department.strip()
            if body.department
            else (current_user.department or "")
        )
        if not department:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Department cannot be empty",
            )

        raw_emp_id = (
            body.employee_id if body.employee_id is not None else body.college_id
        )
        employee_id = raw_emp_id.strip() if raw_emp_id and raw_emp_id.strip() else None

        if employee_id:
            user_conflict = (
                await db.execute(
                    select(User).where(
                        User.college_id == employee_id,
                        User.id != current_user.id,
                    )
                )
            ).scalar_one_or_none()
            if user_conflict:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Employee ID is already claimed by another account",
                )

            fp_conflict = (
                await db.execute(
                    select(FacultyProfile).where(
                        FacultyProfile.employee_id == employee_id,
                        FacultyProfile.user_id != current_user.id,
                    )
                )
            ).scalar_one_or_none()
            if fp_conflict:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Employee ID is already claimed by another account",
                )

        faculty_profile = (
            await db.execute(
                select(FacultyProfile).where(
                    FacultyProfile.user_id == current_user.id
                )
            )
        ).scalar_one_or_none()

        if faculty_profile is None:
            faculty_profile = FacultyProfile(
                user_id=current_user.id,
                access_level=current_user.access_level,
                faculty_category=body.faculty_category or "teaching",
            )
            db.add(faculty_profile)
        elif body.faculty_category is not None:
            faculty_profile.faculty_category = body.faculty_category

        if body.designation is not None:
            faculty_profile.designation = (
                body.designation.strip() if body.designation.strip() else None
            )
        if body.school is not None:
            faculty_profile.school = (
                body.school.strip() if body.school.strip() else None
            )
        faculty_profile.department = department
        if raw_emp_id is not None:
            faculty_profile.employee_id = employee_id
            current_user.college_id = employee_id
        if body.office_location is not None:
            faculty_profile.office_location = (
                body.office_location.strip()
                if body.office_location.strip()
                else None
            )
        if body.requested_level is not None:
            faculty_profile.requested_level = body.requested_level

        current_user.department = department
        if body.bio is not None:
            current_user.bio = body.bio.strip() if body.bio else None
        if body.dm_enabled is not None:
            current_user.dm_enabled = body.dm_enabled
        if body.silence_student_notifications_after_hours is not None:
            current_user.silence_student_notifications_after_hours = (
                body.silence_student_notifications_after_hours
            )
        current_user.is_profile_complete = True

        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Employee ID is already claimed by another account",
            )
        current_user = (
            await db.execute(
                select(User)
                .options(selectinload(User.faculty_profile))
                .where(User.id == current_user.id)
                .execution_options(populate_existing=True)
            )
        ).scalar_one()
        return current_user

    # Student onboarding path
    college_id = current_user.email.split("@")[0].strip()
    department = (
        body.department.strip()
        if body.department
        else (current_user.department or "")
    )

    if not college_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="College ID cannot be empty",
        )
    if not department:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Department cannot be empty",
        )

    stmt = select(User).where(
        User.college_id == college_id, User.id != current_user.id
    )
    res = await db.execute(stmt)
    existing_user = res.scalar_one_or_none()
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="College ID is already claimed by another account",
        )

    current_user.college_id = college_id
    current_user.department = department
    if body.program is not None:
        current_user.program = body.program.strip() if body.program else None
    if body.academic_year is not None:
        current_user.academic_year = (
            body.academic_year.strip() if body.academic_year else None
        )
    if body.semester is not None:
        current_user.semester = (
            body.semester.strip() if body.semester else None
        )
    if body.division is not None:
        current_user.division = (
            body.division.strip() if body.division else None
        )
    if body.bio is not None:
        current_user.bio = body.bio.strip() if body.bio else None
    if body.dm_enabled is not None:
        current_user.dm_enabled = body.dm_enabled

    current_user.is_profile_complete = True

    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="College ID is already claimed by another account",
        )
    current_user = (
        await db.execute(
            select(User)
            .options(selectinload(User.faculty_profile))
            .where(User.id == current_user.id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    return current_user
