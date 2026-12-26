# Provider integration review

Reviewed 2026-12-26. This is a configuration checklist. App approval, account access,
quotas and actual publishing remain subject to live provider checks.

| Provider | Authorization and operational checks | Official reference |
| --- | --- | --- |
| Facebook Pages | Page access token, Page task and relevant approved Page permissions. Check messaging permission and the current messaging window separately. Validate webhook signatures and subscribe each Page. | [Pages](https://developers.facebook.com/docs/pages-api/), [Conversations](https://developers.facebook.com/docs/graph-api/reference/page/conversations/) |
| Instagram | Verify professional account and the selected login flow. Publishing and message permissions depend on that flow. Media must meet the endpoint's format rules and be accessible to Meta. | [Instagram platform](https://developers.facebook.com/docs/instagram-platform/) |
| YouTube | OAuth with upload scope and the intended channel. Uploads need video media. Unverified API projects may face private-upload restrictions. Check quota and processing status. | [videos.insert](https://developers.google.com/youtube/v3/docs/videos/insert) |
| Threads | Separate Threads OAuth scopes and publishing containers. Check container readiness and current publishing limits. | [Threads API](https://developers.facebook.com/docs/threads/threads-api/) |
| LinkedIn | Member and organization scopes differ. Organization posting needs an eligible page role. Versioned Posts API creates and deletes posts. Images and videos use separate upload APIs. Configure `LINKEDIN_API_VERSION` when upgrading the monthly version. Live publication remains unverified. | [Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api), [Images API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api), [Videos API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api), [Versioning](https://learn.microsoft.com/en-us/linkedin/marketing/versioning) |
| X | User-context authorization and write access. Upload media through the supported media API before referencing it. Limits and access depend on the project plan. | [Create post](https://docs.x.com/x-api/posts/create-post) |
| Pinterest | OAuth with board and pin access. Select the destination board and use the supported media source for pin creation. | [Create pin](https://developers.pinterest.com/docs/api/v5/pins-create/) |

## AI providers

Custom OpenAI-compatible gateways require an exact HTTPS base URL in the
operator-controlled AI_CUSTOM_ALLOWED_BASE_URLS comma-separated list. Existing
custom configurations remain stored but cannot send requests until approved.

OpenAI uses Responses, Gemini uses generateContent and Anthropic uses Messages.
Models are explicitly allowlisted in `lib/ai/providers.mjs`. Account entitlement and
rate limits are checked by the provider. Cross-provider fallback is opt-in through
workspace manager consent and applies only to eligible non-streaming requests.
The current shared adapters support text, JSON and bounded image inputs, plus text streaming.
Grounded research uses Gemini search. Video input and streaming cost estimates remain pending.
Non-streaming estimates require configured token rates and provider usage data.

- [OpenAI Responses](https://platform.openai.com/docs/api-reference/responses)
- [Gemini models](https://ai.google.dev/gemini-api/docs/models)
- [Gemini limits](https://ai.google.dev/gemini-api/docs/rate-limits)
- [Claude Messages](https://platform.claude.com/docs/en/api/messages)
- [Claude model deprecations](https://platform.claude.com/docs/en/about-claude/model-deprecations)
- [OpenAI vision](https://developers.openai.com/api/docs/guides/images-vision)
- [Gemini image understanding](https://ai.google.dev/gemini-api/docs/image-understanding)
- [Claude vision](https://platform.claude.com/docs/en/build-with-claude/vision)

For each production destination, record the granted scopes, selected account, last
successful connection check, media validation and provider confirmation. Use authorized
test accounts and obtain approval before public posts, messages or spending.
