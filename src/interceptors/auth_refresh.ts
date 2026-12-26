import { HttpClient, HttpContext, HttpContextToken, HttpInterceptorFn } from "@angular/common/http";
import { inject, Injector } from "@angular/core";
import { Router } from "@angular/router";
import { CookieSessionResponse } from "@models/api";
import { AuthService } from "@services/auth";
import { apiUrl, isApiRequest } from "@utils/api";
import { catchError, finalize, Observable, shareReplay, switchMap, throwError } from "rxjs";

export const SKIP_AUTH_REFRESH = new HttpContextToken<boolean>(() => false);

const EXCLUDED_AUTH_PATHS = ["/auth/login", "/auth/verify-mfa", "/auth/refresh", "/auth/logout"];

let activeRefresh$: Observable<CookieSessionResponse> | null = null;

const isExcludedAuthRequest = (url: string): boolean =>
    EXCLUDED_AUTH_PATHS.some((path) => url.startsWith(apiUrl(path)));

export const authRefreshInterceptor: HttpInterceptorFn = (req, next) => {
    if (
        !isApiRequest(req.url) ||
        req.context.get(SKIP_AUTH_REFRESH) ||
        isExcludedAuthRequest(req.url)
    ) {
        return next(req);
    }

    const http = inject(HttpClient);
    const router = inject(Router);
    const injector = inject(Injector);

    return next(req).pipe(
        catchError((error) => {
            if (error?.status !== 401) {
                return throwError(() => error);
            }

            if (!activeRefresh$) {
                activeRefresh$ = http
                    .post<CookieSessionResponse>(
                        apiUrl("/auth/refresh"),
                        { useCookies: true },
                        {
                            context: new HttpContext().set(SKIP_AUTH_REFRESH, true)
                        }
                    )
                    .pipe(
                        finalize(() => {
                            activeRefresh$ = null;
                        }),
                        shareReplay(1)
                    );
            }

            return activeRefresh$.pipe(
                switchMap(() =>
                    next(req.clone({ context: req.context.set(SKIP_AUTH_REFRESH, true) }))
                ),
                catchError((refreshError) => {
                    injector.get(AuthService).clearSession();

                    if (!router.url.startsWith("/login")) {
                        void router.navigate(["/login"], {
                            queryParams: { returnUrl: router.url }
                        });
                    }

                    return throwError(() => refreshError);
                })
            );
        })
    );
};
