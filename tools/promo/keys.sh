# . tools/promo/keys.sh : ключи Gemini, общие с ~/travel (бесплатный первым, платный запасной). В проект не копировать
export GEMINI_KEY=$(grep -E '^GEMINI_KEY=' ~/travel/.env | cut -d= -f2- | tr -d '"'"'") GEMINI_KEY_PAID=$(grep -E '^GEMINI_KEY_PAID=' ~/travel/.env | cut -d= -f2- | tr -d '"'"'")
