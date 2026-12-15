from typing import Any

from django.db import IntegrityError, transaction
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.accounts.models import User

from .models import Membership, Organization, generate_unique_slug


class OrganizationSerializer(serializers.ModelSerializer[Organization]):
    slug = serializers.SlugField(max_length=80, required=False, allow_blank=True)
    role = serializers.SerializerMethodField()
    member_count = serializers.SerializerMethodField()
    project_count = serializers.SerializerMethodField()

    class Meta:
        model = Organization
        fields = (
            "id",
            "name",
            "slug",
            "role",
            "member_count",
            "project_count",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "role",
            "member_count",
            "project_count",
            "created_at",
            "updated_at",
        )

    def validate_name(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Organization name cannot be blank.")
        return cleaned

    def validate_slug(self, value: str) -> str:
        slug = value.strip().lower()
        if not slug:
            return ""
        queryset = Organization.objects.filter(slug=slug)
        if self.instance is not None and isinstance(self.instance, Organization):
            queryset = queryset.exclude(pk=self.instance.pk)
        if queryset.exists():
            raise serializers.ValidationError("An organization with this slug already exists.")
        return slug

    def create(self, validated_data: dict[str, Any]) -> Organization:
        if not validated_data.get("slug"):
            validated_data["slug"] = generate_unique_slug(validated_data["name"])
        try:
            return super().create(validated_data)
        except IntegrityError as error:
            raise serializers.ValidationError(
                {"slug": ["An organization with this slug already exists."]}
            ) from error

    def update(self, instance: Organization, validated_data: dict[str, Any]) -> Organization:
        if "slug" in validated_data and not validated_data["slug"]:
            validated_data["slug"] = generate_unique_slug(
                validated_data.get("name", instance.name),
                exclude_pk=instance.pk,
            )
        try:
            return super().update(instance, validated_data)
        except IntegrityError as error:
            raise serializers.ValidationError(
                {"slug": ["An organization with this slug already exists."]}
            ) from error

    @extend_schema_field(serializers.ChoiceField(choices=Membership.Role.choices))
    def get_role(self, obj: Organization) -> str:
        annotated = getattr(obj, "current_user_role", None)
        if isinstance(annotated, str):
            return annotated
        membership = self.context.get("membership")
        if isinstance(membership, Membership):
            return membership.role
        return Membership.Role.OWNER

    @extend_schema_field(serializers.IntegerField())
    def get_member_count(self, obj: Organization) -> int:
        annotated = getattr(obj, "member_count", None)
        if isinstance(annotated, int):
            return annotated
        return obj.memberships.count()

    @extend_schema_field(serializers.IntegerField())
    def get_project_count(self, obj: Organization) -> int:
        annotated = getattr(obj, "project_count", None)
        if isinstance(annotated, int):
            return annotated
        return obj.projects.count()


class MembershipSerializer(serializers.ModelSerializer[Membership]):
    user_id = serializers.IntegerField(source="user.id", read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)
    full_name = serializers.CharField(source="user.full_name", read_only=True)

    class Meta:
        model = Membership
        fields = ("id", "user_id", "email", "full_name", "role", "created_at")
        read_only_fields = ("id", "user_id", "email", "full_name", "created_at")


class AddMemberSerializer(serializers.Serializer[Membership]):
    email = serializers.EmailField(max_length=254)
    role = serializers.ChoiceField(choices=Membership.Role.choices, default=Membership.Role.AUDITOR)

    def validate_email(self, value: str) -> str:
        email = value.strip().lower()
        user = User.objects.filter(email=email, is_active=True).first()
        if user is None:
            raise serializers.ValidationError("No active account found with this email.")
        organization: Organization = self.context["organization"]
        if Membership.objects.filter(organization=organization, user=user).exists():
            raise serializers.ValidationError("This user is already a member of this organization.")
        self._target_user = user
        return email

    def create(self, validated_data: dict[str, Any]) -> Membership:
        organization: Organization = self.context["organization"]
        try:
            return Membership.objects.create(
                organization=organization,
                user=self._target_user,
                role=validated_data["role"],
            )
        except IntegrityError as error:
            raise serializers.ValidationError(
                {"email": ["This user is already a member of this organization."]}
            ) from error


class UpdateMemberSerializer(serializers.Serializer[Membership]):
    role = serializers.ChoiceField(choices=Membership.Role.choices)

    def update(self, instance: Membership, validated_data: dict[str, Any]) -> Membership:
        new_role: str = validated_data["role"]
        with transaction.atomic():
            locked = (
                Membership.objects.select_for_update()
                .filter(organization_id=instance.organization_id, role=Membership.Role.OWNER)
                .values_list("pk", flat=True)
            )
            owner_pks = list(locked)
            if (
                instance.role == Membership.Role.OWNER
                and new_role != Membership.Role.OWNER
                and owner_pks == [instance.pk]
            ):
                raise serializers.ValidationError(
                    {"role": ["An organization must have at least one owner."]}
                )
            instance.role = new_role
            instance.save(update_fields=["role"])
        return instance


class UserMembershipSummarySerializer(serializers.ModelSerializer[Membership]):
    organization_id = serializers.IntegerField(source="organization.id", read_only=True)
    organization_name = serializers.CharField(source="organization.name", read_only=True)
    organization_slug = serializers.SlugField(source="organization.slug", read_only=True)

    class Meta:
        model = Membership
        fields = ("organization_id", "organization_name", "organization_slug", "role")
        read_only_fields = fields
