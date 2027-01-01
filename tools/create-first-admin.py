import getpass
import sys

import django

django.setup()

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.utils.text import slugify

from accounts.models import Organization
from api.permissions import ROLE_ADMIN


User = get_user_model()

if User.objects.exists():
    print("An account already exists; existing users were left unchanged.")
    sys.exit(0)

organization_name = input("Organization/site name: ").strip()
username = input("Administrator username: ").strip()
if not organization_name or not username:
    raise SystemExit("Organization and username are required.")

password = getpass.getpass("Administrator password (minimum 12 characters): ")
confirmation = getpass.getpass("Confirm password: ")
if len(password) < 12:
    raise SystemExit("Password must contain at least 12 characters.")
if password != confirmation:
    raise SystemExit("Passwords do not match.")

base_slug = (slugify(organization_name) or "visionx")[:200]
candidate = base_slug
suffix = 1
while Organization.objects.filter(slug=candidate).exists():
    suffix += 1
    candidate = f"{base_slug[:190]}-{suffix}"

organization = Organization.objects.create(
    name=organization_name,
    slug=candidate,
)
user = User.objects.create_user(
    username=username,
    password=password,
    organization=organization,
    is_staff=True,
    is_superuser=True,
)
admin_group, _ = Group.objects.get_or_create(name=ROLE_ADMIN)
user.groups.add(admin_group)

print(f"Administrator '{username}' created for '{organization_name}'.")
