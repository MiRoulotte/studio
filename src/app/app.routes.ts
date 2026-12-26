import { Routes } from "@angular/router";
import { adminGuard, authGuard, guestGuard } from "@guards/auth";

export const routes: Routes = [
    {
        path: "login",
        canActivate: [guestGuard],
        loadComponent: () => import("./login/login").then((m) => m.LoginPage)
    },
    {
        path: "",
        canActivate: [authGuard],
        loadComponent: () => import("./dashboard/dashboard").then((m) => m.DashboardPage),
        children: [
            {
                path: "",
                loadComponent: () => import("./dashboard/home/home").then((m) => m.HomeSection)
            },
            {
                path: "trips",
                loadComponent: () => import("./dashboard/trips/trips").then((m) => m.TripsSection)
            },
            {
                path: "comments",
                loadComponent: () =>
                    import("./dashboard/comments/comments").then((m) => m.CommentsSection)
            },
            {
                path: "gallery",
                loadComponent: () =>
                    import("./dashboard/gallery/gallery").then((m) => m.GallerySection)
            },
            {
                path: "users",
                canActivate: [adminGuard],
                loadComponent: () => import("./dashboard/users/users").then((m) => m.UsersSection)
            },
            {
                path: "settings",
                loadComponent: () =>
                    import("./dashboard/settings/settings").then((m) => m.SettingsSection)
            }
        ]
    },
    {
        path: "**",
        redirectTo: "",
        pathMatch: "full"
    }
];
