resource "yandex_ydb_database_serverless" "cinema" {
  name        = "cinema-ydb"
  folder_id   = var.folder_id
  location_id = "ru-central1"

  serverless_database {
    storage_size_limit = 1
  }
}