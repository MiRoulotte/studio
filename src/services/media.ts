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

export const DEFAULT_IMAGE_QUALITY = 80;
export const DEFAULT_IMAGE_FORMAT: NonNullable<UploadMediaOptions["format"]> = "image/webp";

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
        const isImage = file.type.startsWith("image/");
        const effectiveOptions: UploadMediaOptions = isImage
            ? {
                  ...options,
                  quality: options.quality ?? DEFAULT_IMAGE_QUALITY,
                  format: options.format ?? DEFAULT_IMAGE_FORMAT
              }
            : options;

        let params = new HttpParams();

        if (effectiveOptions.maxWidth) {
            params = params.set("maxWidth", String(effectiveOptions.maxWidth));
        }
        if (effectiveOptions.maxHeight) {
            params = params.set("maxHeight", String(effectiveOptions.maxHeight));
        }
        if (effectiveOptions.rotate !== undefined) {
            params = params.set("rotate", String(effectiveOptions.rotate));
        }
        if (effectiveOptions.quality) {
            params = params.set("quality", String(effectiveOptions.quality));
        }
        if (effectiveOptions.format) {
            params = params.set("format", effectiveOptions.format);
        }
        if (effectiveOptions.width) {
            params = params.set("width", String(effectiveOptions.width));
        }
        if (effectiveOptions.height) {
            params = params.set("height", String(effectiveOptions.height));
        }
        if (effectiveOptions.placeholder) {
            params = params.set("placeholder", effectiveOptions.placeholder);
        }
        if (effectiveOptions.alt) {
            params = params.set("alt", effectiveOptions.alt);
        }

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
