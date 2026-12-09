resource "yandex_alb_target_group" "cinema" {
  name = "cinema-targets"

  target {
    subnet_id  = yandex_vpc_subnet.subnet_a.id
    ip_address = yandex_compute_instance.backend.network_interface[0].ip_address
  }
}

resource "yandex_alb_backend_group" "cinema" {
  name = "cinema-backend-group"

  http_backend {
    name             = "cinema-http-backend"
    weight           = 1
    port             = 8000
    target_group_ids = [yandex_alb_target_group.cinema.id]

    healthcheck {
      timeout             = "2s"
      interval            = "5s"
      healthy_threshold   = 2
      unhealthy_threshold = 2
      healthcheck_port    = 8000

      http_healthcheck {
        path = "/health"
      }
    }
  }
}

resource "yandex_alb_http_router" "cinema" {
  name = "cinema-router"
}

resource "yandex_alb_virtual_host" "cinema" {
  name           = "cinema-vhost"
  http_router_id = yandex_alb_http_router.cinema.id

  route {
    name = "cinema-main-route"
    http_route {
      http_route_action {
        backend_group_id = yandex_alb_backend_group.cinema.id
        timeout          = "30s"
      }
    }
  }
}

resource "yandex_alb_load_balancer" "cinema" {
  name               = "cinema-alb"
  network_id         = yandex_vpc_network.cinema.id
  security_group_ids = [yandex_vpc_security_group.alb.id]

  allocation_policy {
    location {
      zone_id   = var.default_zone
      subnet_id = yandex_vpc_subnet.subnet_a.id
    }
    location {
      zone_id   = var.secondary_zone
      subnet_id = yandex_vpc_subnet.subnet_b.id
    }
  }

  listener {
    name = "http-listener"
    endpoint {
      address {
        external_ipv4_address {}
      }
      ports = [80]
    }
    http {
      handler {
        http_router_id = yandex_alb_http_router.cinema.id
      }
    }
  }
}