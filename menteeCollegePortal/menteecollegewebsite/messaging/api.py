"""
REST API for the Nurses Express dashboard "Send" screen.
All endpoints are admin-only. Compose/send/schedule/test + templates + rules +
history, backed by the same models/tasks/senders as the automation & admin.
"""
from django.utils import timezone
from rest_framework import viewsets, status
from rest_framework.decorators import api_view, permission_classes, action
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from mentee_college_online_school.models import Student, Cohort

from .models import MessageTemplate, MessageRule, ScheduledMessage
from .serializers import (
    MessageTemplateSerializer, MessageRuleSerializer, ScheduledMessageSerializer,
)
from .senders import render
from .tasks import deliver_message, run_due_scan


# ── audience resolution ───────────────────────────────────────────────
def resolve_students(audience, cohort_id=None, student_ids=None):
    qs = Student.objects.select_related("user", "cohort")
    if audience == "cohort" and cohort_id:
        return qs.filter(cohort_id=cohort_id)
    if audience == "students" and student_ids:
        return qs.filter(id__in=student_ids)
    return qs.all()  # "all_students"


# ── templates & rules (full CRUD) ─────────────────────────────────────
class MessageTemplateViewSet(viewsets.ModelViewSet):
    queryset = MessageTemplate.objects.all().order_by("name")
    serializer_class = MessageTemplateSerializer
    permission_classes = [IsAdminUser]


class MessageRuleViewSet(viewsets.ModelViewSet):
    queryset = MessageRule.objects.select_related("template", "cohort").order_by("-active", "name")
    serializer_class = MessageRuleSerializer
    permission_classes = [IsAdminUser]

    @action(detail=True, methods=["post"])
    def send_now(self, request, pk=None):
        """Fire this rule's template to its whole audience immediately."""
        rule = self.get_object()
        students = resolve_students(rule.audience, rule.cohort_id)
        n = 0
        for s in students:
            sm = ScheduledMessage.objects.create(
                student=s, channel=rule.template.channel,
                subject=render(rule.template.subject, s), body=render(rule.template.body, s),
                send_at=timezone.now(), source=f"dashboard-rule:{rule.id}",
            )
            deliver_message.delay(sm.id)
            n += 1
        return Response({"queued": n})

    @action(detail=False, methods=["post"])
    def run_scan(self, request):
        run_due_scan.delay()
        return Response({"status": "scan queued"})


# ── history / log (read + row actions) ────────────────────────────────
class ScheduledMessageViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = ScheduledMessageSerializer
    permission_classes = [IsAdminUser]

    def get_queryset(self):
        qs = ScheduledMessage.objects.select_related("student").order_by("-send_at")
        p = self.request.query_params
        if p.get("status"):
            qs = qs.filter(status=p["status"])
        if p.get("channel"):
            qs = qs.filter(channel=p["channel"])
        if p.get("search"):
            s = p["search"]
            qs = qs.filter(subject__icontains=s)
        return qs[: int(p.get("limit", 200))]

    @action(detail=True, methods=["post"])
    def send_now(self, request, pk=None):
        sm = self.get_object()
        if sm.status in ("pending", "failed"):
            ScheduledMessage.objects.filter(id=sm.id).update(status="pending", error="")
            deliver_message.delay(sm.id)
            return Response({"status": "queued"})
        return Response({"error": "not sendable"}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        sm = self.get_object()
        updated = ScheduledMessage.objects.filter(id=sm.id, status="pending").update(status="cancelled")
        return Response({"cancelled": bool(updated)})


# ── compose / send / schedule / test ──────────────────────────────────
@api_view(["POST"])
@permission_classes([IsAdminUser])
def compose(request):
    d = request.data
    channel = d.get("channel", "email")
    subject = d.get("subject", "")
    body = d.get("body", "")
    if not body.strip():
        return Response({"error": "Message body is required."}, status=400)

    # Test send -> only to the admin's own email.
    if d.get("test"):
        if channel != "email" or not request.user.email:
            return Response({"error": "Test send needs an email channel and an admin email."}, status=400)
        sm = ScheduledMessage.objects.create(
            channel="email", to_email=request.user.email,
            subject=f"[TEST] {subject}", body=render(body) + "\n\n(— test send; variables blank)",
            send_at=timezone.now(), source="dashboard-test",
        )
        deliver_message.delay(sm.id)
        return Response({"test_sent_to": request.user.email})

    students = resolve_students(
        d.get("audience", "all_students"), d.get("cohort_id"), d.get("student_ids"),
    )
    # send_at: ISO string -> schedule; absent -> now.
    send_at = timezone.now()
    scheduled = False
    if d.get("send_at"):
        from django.utils.dateparse import parse_datetime
        parsed = parse_datetime(d["send_at"])
        if parsed:
            send_at = parsed if timezone.is_aware(parsed) else timezone.make_aware(parsed)
            scheduled = send_at > timezone.now()

    created = 0
    ids = []
    for s in students:
        sm = ScheduledMessage.objects.create(
            student=s, channel=channel,
            subject=render(subject, s), body=render(body, s),
            send_at=send_at, source="dashboard-compose",
        )
        created += 1
        if not scheduled:
            ids.append(sm.id)
    # Immediate: enqueue now. Scheduled: Beat's scan delivers at send_at.
    for sid in ids:
        deliver_message.delay(sid)
    return Response({"created": created, "scheduled": scheduled, "send_at": send_at})


@api_view(["GET"])
@permission_classes([IsAdminUser])
def audience_preview(request):
    students = resolve_students(
        request.query_params.get("audience", "all_students"),
        request.query_params.get("cohort_id"),
        request.query_params.getlist("student_ids"),
    )
    count = students.count()
    sample = students.first()
    body = request.query_params.get("body", "")
    return Response({
        "count": count,
        "sample_name": (f"{sample.first_name} {sample.last_name}".strip() if sample else ""),
        "sample_preview": render(body, sample) if (sample and body) else "",
    })


@api_view(["GET"])
@permission_classes([IsAdminUser])
def cohorts(request):
    return Response([
        {"id": str(c.id), "label": str(c)}
        for c in Cohort.objects.filter(is_active=True).order_by("-start_date")
    ])


@api_view(["GET"])
@permission_classes([IsAdminUser])
def student_search(request):
    q = request.query_params.get("q", "").strip()
    qs = Student.objects.select_related("user")
    if q:
        from django.db.models import Q
        qs = qs.filter(Q(first_name__icontains=q) | Q(last_name__icontains=q))
    return Response([
        {"id": str(s.id), "label": f"{s.first_name} {s.last_name}".strip() or str(s)}
        for s in qs[:25]
    ])


@api_view(["GET"])
@permission_classes([IsAdminUser])
def stats(request):
    from django.conf import settings
    today = timezone.localdate()
    # Heuristic: a real Twilio SID is "AC" + 32 chars. The current placeholder
    # is too short, so this correctly reports SMS as unavailable until valid
    # creds are set (no live API round-trip needed).
    sid = settings.TWILIO_ACCOUNT_SID or ""
    sms_enabled = sid.startswith("AC") and len(sid) == 34 and bool(settings.TWILIO_AUTH_TOKEN)
    return Response({
        "sent_today": ScheduledMessage.objects.filter(status="sent", sent_at__date=today).count(),
        "pending": ScheduledMessage.objects.filter(status="pending").count(),
        "failed": ScheduledMessage.objects.filter(status="failed").count(),
        "sms_enabled": sms_enabled,
    })
