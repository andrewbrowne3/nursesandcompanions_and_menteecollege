"""
Celery tasks — the timing + trigger engine.

Beat calls run_due_scan() every minute; it (1) expands active rules into
ScheduledMessage rows, (2) activates dormant EventReminders, and (3) hands due
messages to deliver_message(). deliver_message() atomically claims a row before
sending, so a message is never sent twice even if the scan enqueues it twice.
"""
import logging
from datetime import datetime, timedelta

from celery import shared_task
from django.db import IntegrityError, transaction
from django.utils import timezone

logger = logging.getLogger("messaging")

DEFAULT_SEND_HOUR = 9  # 9am local for rule-generated sends


def _aware(dt):
    if timezone.is_naive(dt) and timezone.get_current_timezone():
        try:
            return timezone.make_aware(dt)
        except Exception:
            return dt
    return dt


@shared_task
def deliver_message(scheduled_message_id):
    """Send one ScheduledMessage. Idempotent: claims the row (pending->sending)
    with a conditional UPDATE; only the claimer sends."""
    from .models import ScheduledMessage
    from . import senders

    claimed = ScheduledMessage.objects.filter(
        id=scheduled_message_id, status="pending",
    ).update(status="sending")
    if not claimed:
        return f"skip {scheduled_message_id} (already handled)"

    sm = ScheduledMessage.objects.get(id=scheduled_message_id)
    try:
        senders.deliver(sm)
        sm.status = "sent"
        sm.sent_at = timezone.now()
        sm.error = ""
    except Exception as e:  # noqa: BLE001
        sm.status = "failed"
        sm.error = str(e)[:2000]
        logger.exception("[messaging] delivery failed for %s", scheduled_message_id)
    finally:
        sm.attempts = (sm.attempts or 0) + 1
        sm.save(update_fields=["status", "sent_at", "error", "attempts"])
    return f"{sm.status} {scheduled_message_id}"


# ── the temporary "sending" status isn't a model choice; treat it as in-flight ──
# (kept out of STATUS_CHOICES so the admin only shows terminal states; the
#  conditional update above still works on the raw column.)


def _queue(student, channel, subject, body, send_at, source, dedup_key=""):
    """Create a ScheduledMessage unless one with this dedup_key already exists."""
    from .models import ScheduledMessage
    try:
        with transaction.atomic():
            ScheduledMessage.objects.create(
                student=student,
                channel=channel,
                subject=subject or "",
                body=body,
                send_at=send_at,
                source=source,
                dedup_key=dedup_key,
            )
            return True
    except IntegrityError:
        return False  # already queued for this (rule, student, occurrence)


def _evaluate_rules():
    """Expand active rules into ScheduledMessage rows for occurrences due today."""
    from .models import MessageRule
    from .senders import render
    from mentee_college_online_school.models import Student, StudentDocument

    today = timezone.localdate()
    created = 0

    for rule in MessageRule.objects.filter(active=True).exclude(trigger="manual").select_related("template", "cohort"):
        tmpl = rule.template

        if rule.trigger == "cohort_date_offset" and rule.cohort and rule.cohort.start_date:
            target = rule.cohort.start_date + timedelta(days=rule.offset_days)
            if target != today:
                continue
            students = Student.objects.filter(cohort=rule.cohort).select_related("user")
            send_at = _aware(datetime.combine(today, datetime.min.time()).replace(hour=DEFAULT_SEND_HOUR))
            for s in students:
                key = f"rule:{rule.id}:student:{s.id}:{today.isoformat()}"
                if _queue(s, tmpl.channel, render(tmpl.subject, s), render(tmpl.body, s),
                          send_at, f"rule:{rule.id}", key):
                    created += 1

        elif rule.trigger == "document_expiring":
            # Required docs expiring exactly offset_days from now.
            target = today - timedelta(days=rule.offset_days)  # offset_days before expiry
            docs = (StudentDocument.objects
                    .filter(valid_until__date=(today + timedelta(days=abs(rule.offset_days))))
                    .filter(category__is_required=True)
                    .prefetch_related("students"))
            if rule.audience == "cohort" and rule.cohort:
                docs = docs.filter(cohort=rule.cohort)
            send_at = _aware(datetime.combine(today, datetime.min.time()).replace(hour=DEFAULT_SEND_HOUR))
            for doc in docs:
                for s in doc.students.select_related("user").all():
                    extra = {"document": doc.title}
                    key = f"rule:{rule.id}:doc:{doc.id}:student:{s.id}"
                    body = render(tmpl.body, s, extra)
                    if _queue(s, tmpl.channel, render(tmpl.subject, s, extra), body,
                              send_at, f"rule:{rule.id}", key):
                        created += 1

    return created


def _process_event_reminders():
    """Activate the calendar app's dormant EventReminders (they had the fields
    but nothing ever sent them)."""
    from mentee_college_online_school.models import EventReminder
    from . import senders

    now = timezone.now()
    sent = 0
    due = EventReminder.objects.filter(reminder_sent=False, remind_at__lte=now).select_related("event", "user")
    for r in due:
        try:
            title = getattr(r.event, "title", "your event")
            when = getattr(r.event, "start_datetime", None)
            body = f"Reminder: {title}" + (f" at {when:%b %d, %I:%M %p}" if when else "")
            method = (r.reminder_method or "email").lower()
            if method == "sms" and getattr(r.user, "profile", None) and getattr(r.user.profile, "phone_number", None):
                senders.send_sms(r.user.profile.phone_number, body)
            elif r.user and r.user.email:
                senders.send_email(r.user.email, f"Reminder: {title}", body)
            else:
                continue
            r.reminder_sent = True
            r.save(update_fields=["reminder_sent"])
            sent += 1
        except Exception:  # noqa: BLE001
            logger.exception("[messaging] event reminder %s failed", r.id)
    return sent


@shared_task
def run_due_scan():
    """Beat entrypoint (every minute): expand rules, activate reminders, and
    dispatch anything due."""
    from .models import ScheduledMessage

    rules_created = _evaluate_rules()
    reminders_sent = _process_event_reminders()

    now = timezone.now()
    due = ScheduledMessage.objects.filter(status="pending", send_at__lte=now).values_list("id", flat=True)
    dispatched = 0
    for sm_id in list(due):
        deliver_message.delay(sm_id)
        dispatched += 1

    return {"rules_created": rules_created, "reminders_sent": reminders_sent, "dispatched": dispatched}
