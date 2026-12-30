# celery.py — messaging (email/SMS) triggered + timed sends.
# Mirrors the Stem Center (andrewslearningbackend) setup, but points at a
# DEDICATED Redis on :6380 so it never touches the shared Channels Redis (:6379).
from __future__ import absolute_import, unicode_literals

import os

from celery import Celery

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "menteecollegewebsite.settings")

app = Celery("menteecollegewebsite")

# Pull config from Django settings (CELERY_* keys).
app.config_from_object("django.conf:settings", namespace="CELERY")

# Discover @shared_task in the messaging app.
app.autodiscover_tasks(["messaging"])
