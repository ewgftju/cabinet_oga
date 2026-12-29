from django.urls import path

from .views import CallbackView, LoginView, LogoutView, MethodsView, MeView

urlpatterns = [
    path("methods", MethodsView.as_view(), name="auth-methods"),
    path("me", MeView.as_view(), name="auth-me"),
    path("keycloak/login", LoginView.as_view(), name="keycloak-login"),
    path("keycloak/callback", CallbackView.as_view(), name="keycloak-callback"),
    path("logout", LogoutView.as_view(), name="logout"),
]
