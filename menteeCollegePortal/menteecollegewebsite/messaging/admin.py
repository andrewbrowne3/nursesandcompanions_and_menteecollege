"""
Admin — authoring + the manual "Send now" buttons (admin actions).

Everything routes through the same senders/tasks as the automated engine, so a
manual send behaves identically to a triggered one.
"""
from django.contrib import admin, messages
from django.utils import timezone

from .models import MessageTemplate, MessageRule, ScheduledMessage
from .senders import render
from .tasks import deliver_message, run_due_scan


@admin.register(MessageTemplate)
class MessageTemplateAdmin(admin.ModelAdmin):
    list_display = ("name", "channel", "subject", "created_at")
    list_filter = ("channel",)
    search_fields = ("name", "subject", "body")
    actions = ["send_test_to_me"]

    @admin.action(description="✉ Send a test of this template to MY email")
    def send_test_to_me(self, request, queryset):
        from .senders import send_email
        to = request.user.email
        if not to:
            self.message_user(request, "Your admin account has no email set.", messages.ERROR)
            return
        n = 0
        for tmpl in queryset:
            try:
                send_email(to, f"[TEST] {tmpl.subject or tmpl.name}",
                           render(tmpl.body) + "\n\n(— test send, variables blank)")
                n += 1
            except Exception as e:  # noqa: BLE001
                self.message_user(request, f"{tmpl.name}: {e}", messages.ERROR)
        if n:
            self.message_user(request, f"Sent {n} test email(s) to {to}.", messages.SUCCESS)


@admin.register(MessageRule)
class MessageRuleAdmin(admin.ModelAdmin):
    list_display = ("name", "trigger", "audience", "cohort", "offset_days", "active")
    list_filter = ("trigger", "audience", "active")
    search_fields = ("name",)
    actions = ["send_to_audience_now", "run_scan_now"]

    def _audience_students(self, rule):
        from mentee_college_online_school.models import Student
        if rule.audience == "cohort" and rule.cohort:
            return Student.objects.filter(cohort=rule.cohort).select_related("user")
        return Student.objects.all().select_related("user")

    @admin.action(description="🚀 Send this rule's template to its audience NOW")
    def send_to_audience_now(self, request, queryset):
        total = 0
        for rule in queryset:
            tmpl = rule.template
            for s in self._audience_students(rule):
                sm = ScheduledMessage.objects.create(
                    student=s, channel=tmpl.channel,
                    subject=render(tmpl.subject, s), body=render(tmpl.body, s),
                    send_at=timezone.now(), source=f"manual-rule:{rule.id}",
                )
                deliver_message.delay(sm.id)
                total += 1
        self.message_user(request, f"Queued {total} message(s) for immediate send.", messages.SUCCESS)

    @admin.action(description="↻ Run the trigger scan now (evaluate all rules)")
    def run_scan_now(self, request, queryset):
        run_due_scan.delay()
        self.message_user(request, "Trigger scan queued.", messages.SUCCESS)


@admin.register(ScheduledMessage)
class ScheduledMessageAdmin(admin.ModelAdmin):
    list_display = ("__str__", "channel", "status", "send_at", "sent_at", "attempts", "source")
    list_filter = ("status", "channel")
    search_fields = ("to_email", "to_phone", "subject", "body", "source")
    readonly_fields = ("sent_at", "error", "attempts", "created_at")
    actions = ["send_now", "cancel_messages"]

    @admin.action(description="🚀 Send now (deliver immediately)")
    def send_now(self, request, queryset):
        n = 0
        for sm in queryset.filter(status="pending"):
            deliver_message.delay(sm.id)
            n += 1
        self.message_user(request, f"Queued {n} message(s) for immediate delivery.", messages.SUCCESS)

    @admin.action(description="✕ Cancel selected (pending only)")
    def cancel_messages(self, request, queryset):
        n = queryset.filter(status="pending").update(status="cancelled")
        self.message_user(request, f"Cancelled {n} message(s).", messages.SUCCESS)
