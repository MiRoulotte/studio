import { HttpErrorResponse } from "@angular/common/http";
import { environment } from "@env";
import { ApiErrorResponse, UserRole } from "@models/api";

const ROLE_WEIGHT: Record<UserRole, number> = {
    reader: 1,
    editor: 2,
    admin: 3
};

export const apiUrl = (path: string): string => {
    const normalized = path.startsWith("/") ? path : `/${path}`;

    return `${environment.apiHost}${normalized}`;
};

export const isApiRequest = (url: string): boolean => url.startsWith(environment.apiHost);

export const hasRole = (role: UserRole | null | undefined, required: UserRole): boolean => {
    if (!role) return false;

    return ROLE_WEIGHT[role] >= ROLE_WEIGHT[required];
};

export const extractApiError = (error: unknown, fallback: string): string => {
    if (error instanceof HttpErrorResponse) {
        const body = error.error as Partial<ApiErrorResponse> | string | null;

        if (body && typeof body === "object" && typeof body.error === "string" && body.error) {
            return body.error;
        }

        if (error.status === 0) {
            return "No se pudo conectar con el servidor.";
        }

        if (error.status === 429) {
            return "Demasiados intentos. Espera un momento e inténtalo de nuevo.";
        }
    }

    return fallback;
};
