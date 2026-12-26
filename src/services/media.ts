import { HttpClient, HttpHeaders, HttpParams } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import {
    Media,
    MediaType,
    PaginatedResponse,
    UpdateMediaPayload,
    UploadMediaOptions
} from "@models/api";
import { apiUrl } from "@utils/api";
import { firstValueFrom } from "rxjs";

export interface ListMediaQuery {
    type?: MediaType;
    page?: number;
    limit?: number;
}

@Injectable({
    providedIn: "root"
})
export class MediaService {
    private readonly http = inject(HttpClient);

    async list(query: ListMediaQuery = {}): Promise<PaginatedResponse<Media>> {
        let params = new HttpParams();

        if (query.type) params = params.set("type", query.type);
        if (query.page) params = params.set("page", String(query.page));
        if (query.limit) params = params.set("limit", String(query.limit));

        return firstValueFrom(
            this.http.get<PaginatedResponse<Media>>(apiUrl("/media"), { params })
        );
    }

    async getById(id: string): Promise<Media> {
        return firstValueFrom(this.http.get<Media>(apiUrl(`/media/${id}`)));
    }

    async upload(file: File, options: UploadMediaOptions = {}): Promise<Media> {
        let params = new HttpParams();

        if (options.maxWidth) params = params.set("maxWidth", String(options.maxWidth));
        if (options.maxHeight) params = params.set("maxHeight", String(options.maxHeight));
        if (options.rotate !== undefined) params = params.set("rotate", String(options.rotate));
        if (options.quality) params = params.set("quality", String(options.quality));
        if (options.format) params = params.set("format", options.format);
        if (options.width) params = params.set("width", String(options.width));
        if (options.height) params = params.set("height", String(options.height));
        if (options.placeholder) params = params.set("placeholder", options.placeholder);
        if (options.alt) params = params.set("alt", options.alt);

        const safeFilename =
            file.name
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, "")
                .replace(/[^\w.\-]/g, "_") || "upload";

        const headers = new HttpHeaders({
            "Content-Type": file.type || "application/octet-stream",
            "X-Filename": safeFilename
        });

        const buffer = await file.arrayBuffer();

        return firstValueFrom(
            this.http.post<Media>(apiUrl("/media"), buffer, {
                params,
                headers
            })
        );
    }

    async update(id: string, payload: UpdateMediaPayload): Promise<Media> {
        return firstValueFrom(this.http.patch<Media>(apiUrl(`/media/${id}`), payload));
    }

    async remove(id: string, force = false): Promise<void> {
        let params = new HttpParams();

        if (force) params = params.set("force", "true");

        await firstValueFrom(this.http.delete<void>(apiUrl(`/media/${id}`), { params }));
    }
}
