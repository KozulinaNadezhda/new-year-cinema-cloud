resource "yandex_iam_service_account" "vm_sa" {
  name        = "cinema-vm-sa-32486"
  description = "Service account for backend VM to access Serverless YDB"
}

resource "yandex_resourcemanager_folder_iam_member" "vm_ydb_editor" {
  folder_id = var.folder_id
  role      = "ydb.editor"
  member    = "serviceAccount:${yandex_iam_service_account.vm_sa.id}"
}

data "yandex_compute_image" "ubuntu" {
  family    = "ubuntu-2404-lts"
  folder_id = "standard-images"
}

resource "yandex_compute_instance" "backend" {
  name               = "cinema-backend"
  zone               = var.default_zone
  platform_id        = "standard-v3"
  service_account_id = yandex_iam_service_account.vm_sa.id

  resources {
    cores         = 2
    memory        = 2
    core_fraction = 20
  }

  boot_disk {
    initialize_params {
      image_id = data.yandex_compute_image.ubuntu.id
      size     = 10
      type     = "network-hdd"
    }
  }

  network_interface {
    subnet_id          = yandex_vpc_subnet.subnet_a.id
    security_group_ids = [yandex_vpc_security_group.vm.id]
    nat                = false
  }

  metadata = {
    user-data = templatefile("${path.module}/cloud-init.yaml.tftpl", {
      ssh_public_key   = trimspace(file(pathexpand(var.ssh_public_key_path)))
      requirements_b64 = filebase64("${path.module}/../app/requirements.txt")
      app_py_b64       = filebase64("${path.module}/../app/app.py")
      index_html_b64   = filebase64("${path.module}/../app/templates/index.html")
      static_bucket    = yandex_storage_bucket.static.bucket
      ydb_endpoint     = yandex_ydb_database_serverless.cinema.ydb_api_endpoint
      ydb_database     = yandex_ydb_database_serverless.cinema.database_path
    })
  }

  depends_on = [
    yandex_resourcemanager_folder_iam_member.vm_ydb_editor,
    yandex_vpc_route_table.egress
  ]
}