output "app_url" {
  description = "Публичный адрес сайта через Application Load Balancer"
  value       = "http://${yandex_alb_load_balancer.cinema.listener[0].endpoint[0].address[0].external_ipv4_address[0].address}"
}

output "static_bucket_url" {
  description = "URL бакета Object Storage со статикой"
  value       = "https://storage.yandexcloud.net/${yandex_storage_bucket.static.bucket}"
}

output "backend_private_ip" {
  description = "Внутренний IP закрытой ВМ (недоступна напрямую из интернета)"
  value       = yandex_compute_instance.backend.network_interface[0].ip_address
}

output "ydb_database_path" {
  description = "Путь к базе данных Serverless YDB"
  value       = yandex_ydb_database_serverless.cinema.database_path
}