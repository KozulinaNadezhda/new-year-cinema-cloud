variable "folder_id" {
  type        = string
  description = "ID учебного каталога Yandex Cloud"
}

variable "default_zone" {
  type        = string
  description = "Основная зона доступности для ВМ и шлюза"
  default     = "ru-central1-a"
}

variable "secondary_zone" {
  type        = string
  description = "Вторая зона доступности для подсети балансировщика"
  default     = "ru-central1-d"
}

variable "bucket_name" {
  type        = string
  description = "Глобально уникальное имя бакета Object Storage для статики"
}

variable "ssh_public_key_path" {
  type        = string
  description = "Путь к локальному публичному SSH-ключу (.pub)"
  default     = "~/.ssh/id_ed25519.pub"
}