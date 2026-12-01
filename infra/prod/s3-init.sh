#!/bin/sh
# Üretim: bucket'ları oluşturur, CORS'u yalnızca uygulama adresine açar. İdempotent.
set -eu
cat > /tmp/cors.json <<JSON
{
  "CORSRules": [
    {
      "AllowedOrigins": ["https://${APP_HOST}"],
      "AllowedMethods": ["GET", "PUT", "HEAD"],
      "AllowedHeaders": ["*"],
      "ExposeHeaders": ["ETag"],
      "MaxAgeSeconds": 3600
    }
  ]
}
JSON
for bucket in $S3_BUCKETS; do
  aws --endpoint-url "$S3_ENDPOINT" s3api head-bucket --bucket "$bucket" 2>/dev/null ||
    aws --endpoint-url "$S3_ENDPOINT" s3api create-bucket --bucket "$bucket"
  aws --endpoint-url "$S3_ENDPOINT" s3api put-bucket-cors --bucket "$bucket" \
    --cors-configuration file:///tmp/cors.json
done
echo "s3-init tamam"
