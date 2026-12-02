import { initContract } from "@ts-rest/core";
import { z } from "zod";
import {
  BatchNoteRequestSchema,
  BatchNoteSchema,
} from "@monkeytype/schemas/batch-notes";
import { IdSchema } from "@monkeytype/schemas/util";
import {
  CommonResponses,
  meta,
  MonkeyResponseSchema,
  responseWithData,
} from "./util/api";

export const GetBatchNotesResponseSchema = responseWithData(
  z.array(BatchNoteSchema),
);
export type GetBatchNotesResponse = z.infer<typeof GetBatchNotesResponseSchema>;

export const CreateBatchNoteResponseSchema = responseWithData(
  z.object({ batchNoteId: IdSchema }),
);
export type CreateBatchNoteResponse = z.infer<
  typeof CreateBatchNoteResponseSchema
>;

export const BatchNoteIdParamsSchema = z.object({
  batchNoteId: IdSchema,
});
export type BatchNoteIdParams = z.infer<typeof BatchNoteIdParamsSchema>;

const c = initContract();
export const batchNotesContract = c.router(
  {
    get: {
      summary: "get batch notes",
      description: "Get the release notes of every batch, newest first.",
      method: "GET",
      path: "",
      responses: {
        200: GetBatchNotesResponseSchema,
      },
      metadata: meta({
        rateLimit: "batchNotesGet",
        authenticationOptions: {
          isPublic: true,
        },
      }),
    },
    create: {
      summary: "create batch note",
      description: "Publish the release notes of a new batch.",
      method: "POST",
      path: "",
      body: BatchNoteRequestSchema.strict(),
      responses: {
        200: CreateBatchNoteResponseSchema,
      },
      metadata: meta({
        rateLimit: "batchNotesAdd",
        requirePermission: "admin",
      }),
    },
    update: {
      summary: "update batch note",
      description: "Replace the release notes of a batch.",
      method: "PUT",
      path: "/:batchNoteId",
      pathParams: BatchNoteIdParamsSchema,
      body: BatchNoteRequestSchema.strict(),
      responses: {
        200: MonkeyResponseSchema,
      },
      metadata: meta({
        rateLimit: "batchNotesUpdate",
        requirePermission: "admin",
      }),
    },
    delete: {
      summary: "delete batch note",
      description: "Delete the release notes of a batch.",
      method: "DELETE",
      path: "/:batchNoteId",
      pathParams: BatchNoteIdParamsSchema,
      body: c.noBody(),
      responses: {
        200: MonkeyResponseSchema,
      },
      metadata: meta({
        rateLimit: "batchNotesRemove",
        requirePermission: "admin",
      }),
    },
  },
  {
    pathPrefix: "/batch-notes",
    strictStatusCodes: true,
    metadata: meta({
      openApiTags: "batch-notes",
    }),
    commonResponses: CommonResponses,
  },
);
