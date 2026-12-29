import { HttpClient, HttpParams } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import {
    ContentStatus,
    CreateStagePayload,
    PaginatedResponse,
    Stage,
    StagePreview,
    UpdateStagePayload
} from "@models/api";
import { apiUrl } from "@utils/api";
import { firstValueFrom } from "rxjs";

export interface ListStagesQuery {
    status?: ContentStatus;
    page?: number;
    limit?: number;
}

@Injectable({
    providedIn: "root"
})
export class StagesService {
    private readonly http = inject(HttpClient);

    async list(tripId: string, query: ListStagesQuery = {}): Promise<PaginatedResponse<StagePreview>> {
        let params = new HttpParams();

        if (query.status) params = params.set("status", query.status);
        if (query.page) params = params.set("page", String(query.page));
        if (query.limit) params = params.set("limit", String(query.limit));

        return firstValueFrom(
            this.http.get<PaginatedResponse<StagePreview>>(apiUrl(`/trips/${tripId}/stages`), {
                params
            })
        );
    }

    async getById(tripId: string, idOrSlug: string): Promise<Stage> {
        return firstValueFrom(
            this.http.get<Stage>(apiUrl(`/trips/${tripId}/stages/${idOrSlug}`))
        );
    }

    async create(tripId: string, payload: CreateStagePayload): Promise<Stage> {
        return firstValueFrom(
            this.http.post<Stage>(apiUrl(`/trips/${tripId}/stages`), payload)
        );
    }

    async update(tripId: string, id: string, payload: UpdateStagePayload): Promise<Stage> {
        return firstValueFrom(
            this.http.patch<Stage>(apiUrl(`/trips/${tripId}/stages/${id}`), payload)
        );
    }

    async remove(tripId: string, id: string): Promise<void> {
        await firstValueFrom(this.http.delete<void>(apiUrl(`/trips/${tripId}/stages/${id}`)));
    }
}
