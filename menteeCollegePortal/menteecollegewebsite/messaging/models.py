"""
Triggered + timed student messaging (email / SMS).

Model overview:
  MessageTemplate  — reusable content with {variables}.
  MessageRule      — a trigger + timing rule the engine expands into sends.
  ScheduledMessage — one concrete queued send (the unit the worker delivers).
                     Covers one-off admin sends, manual "send now", and
                     rule/reminder-generated sends alike.
"""
from django.db import models

CHANNEL_CHOICES = (
    ("email", "Email"),
    ("sms", "SMS"),
)


class MessageTemplate(models.Model):
    """Reusable content. Body/subject support {first_name} {last_name}
    {cohort} {email} {phone} placeholders, filled per-recipient at send time."""
    name = models.CharField(max_length=200, unique=True)
    channel = models.CharField(max_length=10, choices=CHANNEL_CHOICES, default="email")
    subject = models.CharField(max_length=255, blank=True, help_text="Email only")
    body = models.TextField(help_text="Supports {first_name} {last_name} {cohort} {email} {phone}")
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.name} ({self.channel})"


class MessageRule(models.Model):
    """A trigger + timing rule. The Beat scan evaluates active rules and creates
    ScheduledMessage rows (idempotent via dedup_key), which the worker delivers."""

    TRIGGER_CHOICES = (
        ("manual", "Manual only (no auto-send)"),
        ("cohort_date_offset", "N days relative to cohort start date"),
        ("document_expiring", "N days before a required document expires"),
    )
    AUDIENCE_CHOICES = (
        ("all_students", "All students"),
        ("cohort", "A specific cohort"),
    )

    name = models.CharField(max_length=200)
    template = models.ForeignKey(MessageTemplate, on_delete=models.PROTECT)
    trigger = models.CharField(max_length=32, choices=TRIGGER_CHOICES, default="manual")
    audience = models.CharField(max_length=20, choices=AUDIENCE_CHOICES, default="all_students")
    # For audience == cohort, and for cohort_date_offset trigger.
    cohort = models.ForeignKey(
        "mentee_college_online_school.Cohort", on_delete=models.CASCADE,
        null=True, blank=True, related_name="message_rules",
    )
    # Negative = before the anchor date (e.g. -3 = three days before).
    offset_days = models.IntegerField(default=0, help_text="Days relative to the trigger's anchor date")
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.name} [{self.get_trigger_display()}]"


class ScheduledMessage(models.Model):
    """One concrete send. Source of truth for delivery state (so the Redis
    broker stays disposable — a re-scan re-enqueues anything still pending)."""

    STATUS_CHOICES = (
        ("pending", "Pending"),
        ("sent", "Sent"),
        ("failed", "Failed"),
        ("cancelled", "Cancelled"),
    )

    student = models.ForeignKey(
        "mentee_college_online_school.Student", on_delete=models.CASCADE,
        null=True, blank=True, related_name="scheduled_messages",
    )
    # Ad-hoc recipients (used when there's no Student row); resolved from
    # `student` otherwise.
    to_email = models.EmailField(blank=True)
    to_phone = models.CharField(max_length=20, blank=True)

    channel = models.CharField(max_length=10, choices=CHANNEL_CHOICES, default="email")
    subject = models.CharField(max_length=255, blank=True)
    body = models.TextField()

    send_at = models.DateTimeField(help_text="When to deliver (UTC-naive per Django tz)")
    status = models.CharField(max_length=12, choices=STATUS_CHOICES, default="pending")
    sent_at = models.DateTimeField(null=True, blank=True)
    error = models.TextField(blank=True)
    attempts = models.PositiveIntegerField(default=0)

    # Provenance + idempotency.
    source = models.CharField(max_length=100, blank=True, help_text="manual / rule:<id> / reminder:<id>")
    dedup_key = models.CharField(
        max_length=200, blank=True, db_index=True,
        help_text="Unique per (rule, recipient, occurrence) so triggers never double-send",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=["status", "send_at"]),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["dedup_key"], condition=~models.Q(dedup_key=""),
                name="uniq_nonempty_dedup_key",
            ),
        ]
        ordering = ("-send_at",)

    def __str__(self):
        who = self.student or self.to_email or self.to_phone or "?"
        return f"{self.channel} -> {who} @ {self.send_at:%Y-%m-%d %H:%M} [{self.status}]"

    def resolved_email(self):
        if self.to_email:
            return self.to_email
        if self.student and self.student.user:
            return self.student.user.email
        return ""

    def resolved_phone(self):
        return self.to_phone or (self.student.phone_number if self.student else "")
