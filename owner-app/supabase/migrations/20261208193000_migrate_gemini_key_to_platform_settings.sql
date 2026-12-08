UPDATE public.platform_settings AS settings
SET gemini_api_key = secrets.gemini_api_key
FROM public.platform_secret_settings AS secrets
WHERE secrets.id = 1
  AND coalesce(secrets.gemini_api_key, '') <> ''
  AND settings.id = (
    SELECT id
    FROM public.platform_settings
    ORDER BY updated_at DESC
    LIMIT 1
  )
  AND coalesce(settings.gemini_api_key, '') = '';

NOTIFY pgrst, 'reload schema';
