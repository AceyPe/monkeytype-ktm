import { initContract } from "@ts-rest/core";
import { z } from "zod";
import {
  CommonResponses,
  meta,
  MonkeyResponseSchema,
  responseWithData,
} from "./util/api";
import { FaqItemsSchema } from "@monkeytype/schemas/faq";

export const GetFaqResponseSchema = responseWithData(FaqItemsSchema);
export type GetFaqResponse = z.infer<typeof GetFaqResponseSchema>;

export const UpdateFaqRequestSchema = z.object({
  items: FaqItemsSchema,
});
export type UpdateFaqRequest = z.infer<typeof UpdateFaqRequestSchema>;

const c = initContract();

export const faqContract = c.router(
  {
    get: {
      summary: "get faq",
      description: "Get the FAQ questions and answers shown on the about page.",
      method: "GET",
      path: "",
      responses: {
        200: GetFaqResponseSchema,
      },
      metadata: meta({
        rateLimit: "faqGet",
        authenticationOptions: {
          isPublic: true,
        },
      }),
    },
    update: {
      summary: "update faq",
      description:
        "Replace all FAQ questions and answers. The order of the items is kept.",
      method: "PUT",
      path: "",
      body: UpdateFaqRequestSchema.strict(),
      responses: {
        200: MonkeyResponseSchema,
      },
      metadata: meta({
        rateLimit: "faqUpdate",
        requirePermission: "admin",
      }),
    },
  },
  {
    pathPrefix: "/faq",
    strictStatusCodes: true,
    metadata: meta({
      openApiTags: "faq",
    }),
    commonResponses: CommonResponses,
  },
);
