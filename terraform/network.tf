resource "yandex_vpc_network" "cinema" {
  name = "cinema-net"
}

# NAT-шлюз, чтобы закрытая ВМ могла скачивать пакеты и общаться с YDB
resource "yandex_vpc_gateway" "nat" {
  name = "cinema-nat"

  shared_egress_gateway {}
}

resource "yandex_vpc_route_table" "egress" {
  name       = "cinema-egress"
  network_id = yandex_vpc_network.cinema.id

  static_route {
    destination_prefix = "0.0.0.0/0"
    gateway_id         = yandex_vpc_gateway.nat.id
  }
}

resource "yandex_vpc_subnet" "subnet_a" {
  name           = "cinema-subnet-a"
  zone           = var.default_zone
  network_id     = yandex_vpc_network.cinema.id
  v4_cidr_blocks = ["10.10.0.0/24"]
  route_table_id = yandex_vpc_route_table.egress.id
}

resource "yandex_vpc_subnet" "subnet_b" {
  name           = "cinema-subnet-d"
  zone           = var.secondary_zone
  network_id     = yandex_vpc_network.cinema.id
  v4_cidr_blocks = ["10.20.0.0/24"]
  route_table_id = yandex_vpc_route_table.egress.id
}

# Группа безопасности для Application Load Balancer (вход из интернета на порт 80)
resource "yandex_vpc_security_group" "alb" {
  name       = "cinema-alb-sg"
  network_id = yandex_vpc_network.cinema.id

  ingress {
    description       = "Load balancer healthchecks"
    protocol          = "TCP"
    port              = 30080
    predefined_target = "loadbalancer_healthchecks"
  }

  ingress {
    description    = "HTTP traffic from Internet"
    protocol       = "TCP"
    port           = 80
    v4_cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    description    = "Allow all outgoing traffic"
    protocol       = "ANY"
    from_port      = 0
    to_port        = 65535
    v4_cidr_blocks = ["0.0.0.0/0"]
  }
}

# Группа безопасности для закрытой ВМ (доступна ТОЛЬКО через балансировщик)
resource "yandex_vpc_security_group" "vm" {
  name       = "cinema-vm-sg"
  network_id = yandex_vpc_network.cinema.id

  ingress {
    description       = "HTTP from ALB"
    protocol          = "TCP"
    port              = 8000
    security_group_id = yandex_vpc_security_group.alb.id
  }

  ingress {
    description       = "Healthchecks from ALB"
    protocol          = "TCP"
    port              = 8000
    predefined_target = "loadbalancer_healthchecks"
  }

  egress {
    description    = "Allow outgoing traffic via NAT"
    protocol       = "ANY"
    from_port      = 0
    to_port        = 65535
    v4_cidr_blocks = ["0.0.0.0/0"]
  }
}