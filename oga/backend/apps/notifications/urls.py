from django.urls import path

from .views import CountView, DetailView, FeedView, ReadAllView

urlpatterns = [
    path("", FeedView.as_view(), name="notifications"),
    path("count/", CountView.as_view(), name="notifications-count"),
    path("read-all/", ReadAllView.as_view(), name="notifications-read-all"),
    path("<uuid:pk>/", DetailView.as_view(), name="notifications-detail"),
]
