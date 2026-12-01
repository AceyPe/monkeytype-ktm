import { initContract } from "@ts-rest/core";
import { z } from "zod";
import { CreatePSARequestSchema, PSASchema } from "@monkeytype/schemas/psas";
import { IdSchema } from "@monkeytype/schemas/util";
import {
  CommonResponses,
  meta,
  MonkeyResponseSchema,
  responseWithData,
} from "./util/api";

export const GetPsaResponseSchema = responseWithData(z.array(PSASchema));
export type GetPsaResponse = z.infer<typeof GetPsaResponseSchema>;

export const CreatePsaResponseSchema = responseWithData(
  z.object({ psaId: IdSchema }),
);
export type CreatePsaResponse = z.infer<typeof CreatePsaResponseSchema>;

export const PsaIdParamsSchema = z.object({
  psaId: IdSchema,
});
export type PsaIdParams = z.infer<typeof PsaIdParamsSchema>;

const c = initContract();
export const psasContract = c.router(
  {
    get: {
      summary: "get psas",
      description: "Get list of public service announcements",
      method: "GET",
      path: "",
      responses: {
        200: GetPsaResponseSchema,
      },
      metadata: meta({
        rateLimit: "psaGet",
        authenticationOptions: {
          isPublic: true,
        },
      }),
    },
    create: {
      summary: "create psa",
      description: "Publish a new announcement.",
      method: "POST",
      path: "",
      body: CreatePSARequestSchema.strict(),
      responses: {
        200: CreatePsaResponseSchema,
      },
      metadata: meta({
        rateLimit: "psaAdd",
        requirePermission: "admin",
      }),
    },
    delete: {
      summary: "delete psa",
      description: "Delete an announcement.",
      method: "DELETE",
      path: "/:psaId",
      pathParams: PsaIdParamsSchema,
      body: c.noBody(),
      responses: {
        200: MonkeyResponseSchema,
      },
      metadata: meta({
        rateLimit: "psaRemove",
        requirePermission: "admin",
      }),
    },
  },
  {
    pathPrefix: "/psas",
    strictStatusCodes: true,
    metadata: meta({
      openApiTags: "psas",
    }),
    commonResponses: CommonResponses,
  },
);
