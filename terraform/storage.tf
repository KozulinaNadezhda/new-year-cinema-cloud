resource "yandex_iam_service_account" "storage_sa" {
  name        = "cinema-storage-sa-32486"
  description = "Service account for static bucket management"
}

resource "yandex_resourcemanager_folder_iam_member" "storage_admin" {
  folder_id = var.folder_id
  role      = "storage.admin"
  member    = "serviceAccount:${yandex_iam_service_account.storage_sa.id}"
}

resource "yandex_iam_service_account_static_access_key" "storage_key" {
  service_account_id = yandex_iam_service_account.storage_sa.id
  description        = "Static key for uploading static files via Terraform"
}

resource "yandex_storage_bucket" "static" {
  bucket     = var.bucket_name
  access_key = yandex_iam_service_account_static_access_key.storage_key.access_key
  secret_key = yandex_iam_service_account_static_access_key.storage_key.secret_key

  anonymous_access_flags {
    read        = true
    list        = false
    config_read = false
  }

  force_destroy = true

  depends_on = [yandex_resourcemanager_folder_iam_member.storage_admin]
}

resource "yandex_storage_object" "style_css" {
  bucket       = yandex_storage_bucket.static.bucket
  key          = "style.css"
  source       = "${path.module}/../static/style.css"
  source_hash  = filemd5("${path.module}/../static/style.css")
  content_type = "text/css; charset=utf-8"
  access_key   = yandex_iam_service_account_static_access_key.storage_key.access_key
  secret_key   = yandex_iam_service_account_static_access_key.storage_key.secret_key
}

resource "yandex_storage_object" "app_js" {
  bucket       = yandex_storage_bucket.static.bucket
  key          = "app.js"
  source       = "${path.module}/../static/app.js"
  source_hash  = filemd5("${path.module}/../static/app.js")
  content_type = "application/javascript; charset=utf-8"
  access_key   = yandex_iam_service_account_static_access_key.storage_key.access_key
  secret_key   = yandex_iam_service_account_static_access_key.storage_key.secret_key
}

resource "yandex_storage_object" "logo_svg" {
  bucket       = yandex_storage_bucket.static.bucket
  key          = "logo.svg"
  source       = "${path.module}/../static/logo.svg"
  source_hash  = filemd5("${path.module}/../static/logo.svg")
  content_type = "image/svg+xml"
  access_key   = yandex_iam_service_account_static_access_key.storage_key.access_key
  secret_key   = yandex_iam_service_account_static_access_key.storage_key.secret_key
}