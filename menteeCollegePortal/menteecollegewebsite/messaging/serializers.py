from rest_framework import serializers

from .models import MessageTemplate, MessageRule, ScheduledMessage


class MessageTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = MessageTemplate
        fields = ["id", "name", "channel", "subject", "body", "created_at"]
        read_only_fields = ["id", "created_at"]


class MessageRuleSerializer(serializers.ModelSerializer):
    template_name = serializers.CharField(source="template.name", read_only=True)
    trigger_display = serializers.CharField(source="get_trigger_display", read_only=True)
    cohort_label = serializers.SerializerMethodField()

    class Meta:
        model = MessageRule
        fields = [
            "id", "name", "template", "template_name", "trigger", "trigger_display",
            "audience", "cohort", "cohort_label", "offset_days", "active", "created_at",
        ]
        read_only_fields = ["id", "created_at"]

    def get_cohort_label(self, obj):
        return str(obj.cohort) if obj.cohort else ""


class ScheduledMessageSerializer(serializers.ModelSerializer):
    recipient = serializers.SerializerMethodField()

    class Meta:
        model = ScheduledMessage
        fields = [
            "id", "recipient", "channel", "subject", "body", "send_at", "status",
            "sent_at", "error", "attempts", "source", "created_at",
        ]
        read_only_fields = fields

    def get_recipient(self, obj):
        if obj.student:
            return f"{obj.student.first_name} {obj.student.last_name}".strip() or str(obj.student)
        return obj.to_email or obj.to_phone or "—"
