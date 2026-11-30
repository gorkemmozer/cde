#!/bin/sh
# Bucket'ları oluşturur ve tarayıcıdan presigned yükleme için CORS uygular. İdempotenttir.
set -eu
for bucket in $S3_BUCKETS; do
  if aws --endpoint-url "$S3_ENDPOINT" s3api head-bucket --bucket "$bucket" 2>/dev/null; then
    echo "bucket mevcut: $bucket"
  else
    aws --endpoint-url "$S3_ENDPOINT" s3api create-bucket --bucket "$bucket"
    echo "bucket oluşturuldu: $bucket"
  fi
  aws --endpoint-url "$S3_ENDPOINT" s3api put-bucket-cors --bucket "$bucket" \
    --cors-configuration file:///infra/cors.json
done
echo "s3-init tamam"
