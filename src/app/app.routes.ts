import { Routes } from "@angular/router";
import { authGuard, guestGuard } from "@guards/auth";

export const routes: Routes = [
    {
        path: "login",
        canActivate: [guestGuard],
        loadComponent: () => import("./login/login").then((m) => m.LoginPage)
    },
    {
        path: "",
        canActivate: [authGuard],
        loadComponent: () => import("./dashboard/dashboard").then((m) => m.DashboardPage)
    },
    {
        path: "**",
        redirectTo: "",
        pathMatch: "full"
    }
];
