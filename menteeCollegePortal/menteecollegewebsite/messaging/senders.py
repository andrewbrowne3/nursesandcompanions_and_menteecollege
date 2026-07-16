"""
Delivery layer — same channels the app already uses (Django SMTP + Twilio),
centralized so triggers, the admin "Send now" button, and the worker all share
one code path.
"""
import logging

from django.conf import settings
from django.core.mail import send_mail

logger = logging.getLogger("messaging")


def render(text, student=None, extra=None):
    """Fill {first_name} {last_name} {cohort} {email} {phone} placeholders.
    Unknown placeholders are left intact (no crash on stray braces)."""
    ctx = {
        "first_name": "", "last_name": "", "cohort": "", "email": "", "phone": "",
    }
    if student is not None:
        ctx["first_name"] = student.first_name or ""
        ctx["last_name"] = student.last_name or ""
        ctx["cohort"] = str(student.cohort) if getattr(student, "cohort", None) else ""
        ctx["email"] = student.user.email if student.user else ""
        ctx["phone"] = student.phone_number or ""
    if extra:
        ctx.update(extra)
    out = text or ""
    for k, v in ctx.items():
        out = out.replace("{" + k + "}", str(v))
    return out


def send_email(to_email, subject, body):
    if not to_email:
        raise ValueError("No email address for recipient")
    send_mail(
        subject or "(no subject)",
        body,
        settings.EMAIL_HOST_USER,
        [to_email],
        fail_silently=False,
    )
    logger.info("[messaging] email sent to %s", to_email)


def send_sms(to_phone, body):
    if not to_phone:
        raise ValueError("No phone number for recipient")
    # Imported lazily so the web process doesn't need twilio loaded unless used.
    from twilio.rest import Client

    client = Client(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN)
    client.messages.create(
        body=body,
        from_=settings.TWILIO_PHONE_NUMBER,
        to=to_phone,
    )
    logger.info("[messaging] sms sent to %s", to_phone)


def deliver(scheduled_message):
    """Send one ScheduledMessage now; returns True on success. Caller updates
    status (kept here side-effect-free beyond the actual send)."""
    if scheduled_message.channel == "email":
        send_email(
            scheduled_message.resolved_email(),
            scheduled_message.subject,
            scheduled_message.body,
        )
    elif scheduled_message.channel == "sms":
        send_sms(scheduled_message.resolved_phone(), scheduled_message.body)
    else:
        raise ValueError(f"Unknown channel {scheduled_message.channel!r}")
    return True
