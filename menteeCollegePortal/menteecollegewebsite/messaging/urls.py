from django.urls import path, include
from rest_framework.routers import DefaultRouter

from . import api

router = DefaultRouter()
router.register("templates", api.MessageTemplateViewSet, basename="msg-template")
router.register("rules", api.MessageRuleViewSet, basename="msg-rule")
router.register("scheduled", api.ScheduledMessageViewSet, basename="msg-scheduled")

urlpatterns = [
    path("compose/", api.compose),
    path("audience-preview/", api.audience_preview),
    path("cohorts/", api.cohorts),
    path("student-search/", api.student_search),
    path("stats/", api.stats),
    path("", include(router.urls)),
]
