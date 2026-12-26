import { HttpInterceptorFn } from "@angular/common/http";
import { isApiRequest } from "@utils/api";

export const withCredentialsInterceptor: HttpInterceptorFn = (req, next) => {
    if (!isApiRequest(req.url)) {
        return next(req);
    }

    return next(req.clone({ withCredentials: true }));
};
