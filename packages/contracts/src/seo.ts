import { initContract } from "@ts-rest/core";
import { z } from "zod";
import {
  CommonResponses,
  meta,
  MonkeyResponseSchema,
  responseWithData,
} from "./util/api";
import { SeoSettingsSchema } from "@monkeytype/schemas/seo";

export const GetSeoResponseSchema = responseWithData(SeoSettingsSchema);
export type GetSeoResponse = z.infer<typeof GetSeoResponseSchema>;

export const UpdateSeoRequestSchema = SeoSettingsSchema;
export type UpdateSeoRequest = z.infer<typeof UpdateSeoRequestSchema>;

const c = initContract();

export const seoContract = c.router(
  {
    get: {
      summary: "get seo",
      description:
        "Get the title, description and keywords of every page of the site.",
      method: "GET",
      path: "",
      responses: {
        200: GetSeoResponseSchema,
      },
      metadata: meta({
        rateLimit: "seoGet",
        authenticationOptions: {
          isPublic: true,
        },
      }),
    },
    update: {
      summary: "update seo",
      description:
        "Replace the title, description and keywords of every page of the site.",
      method: "PUT",
      path: "",
      body: UpdateSeoRequestSchema,
      responses: {
        200: MonkeyResponseSchema,
      },
      metadata: meta({
        rateLimit: "seoUpdate",
        requirePermission: "admin",
      }),
    },
  },
  {
    pathPrefix: "/seo",
    strictStatusCodes: true,
    metadata: meta({
      openApiTags: "seo",
    }),
    commonResponses: CommonResponses,
  },
);
