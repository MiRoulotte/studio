import { inject } from "@angular/core";
import { CanActivateFn, Router } from "@angular/router";
import { AuthService } from "@services/auth";
import { hasRole } from "@utils/api";

export const authGuard: CanActivateFn = async (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const user = await auth.ensureSession();

    if (!user) {
        return router.createUrlTree(["/login"], {
            queryParams: state.url && state.url !== "/" ? { returnUrl: state.url } : undefined
        });
    }

    if (!hasRole(user.role, "editor")) {
        await auth.logout();
        return router.createUrlTree(["/login"], {
            queryParams: { error: "forbidden" }
        });
    }

    return true;
};

export const adminGuard: CanActivateFn = async () => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const user = await auth.ensureSession();

    if (!user) {
        return router.createUrlTree(["/login"]);
    }

    if (!hasRole(user.role, "admin")) {
        return router.createUrlTree(["/"]);
    }

    return true;
};

export const guestGuard: CanActivateFn = async () => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const user = await auth.ensureSession();

    if (user && hasRole(user.role, "editor")) {
        return router.createUrlTree(["/"]);
    }

    return true;
};
