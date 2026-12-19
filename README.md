# 🎄 Новогодний киноклуб — Облачное CRUD-приложение в Yandex Cloud

Уютный веб-трекер новогодних фильмов и сериалов в эстетике винтажного кинозала (карточки в виде бумажных кинобилетов, штамп «ПОСМОТРЕНО ★», гирлянда и переключаемый снегопад).

Проект реализует полный цикл операций **CRUD** и развёртывается в **Yandex Cloud** с помощью единой конфигурации **Terraform**:
- статические файлы загружаются напрямую из публичного бакета **Yandex Object Storage** с корректными MIME-типами;
- пользовательский трафик проходит через **Yandex Application Load Balancer (ALB)**;
- бэкенд-приложение работает на закрытой ВМ без публичного IP-адреса внутри **Yandex VPC**;
- данные сохраняются в бессерверной базе **Yandex Managed Service for YDB (Serverless)**;
- метрики и оповещения настраиваются в **Yandex Monium**.

---

## 🏗 Архитектура проекта

![Схема архитектуры проекта](docs/architecture.png)

Исходник схемы в Draw.io: [`docs/architecture.drawio`](docs/architecture.drawio)

```text
Пользователь (Браузер)
   │
   ├──(HTTPS: style.css, app.js, logo.svg)──▶ [Object Storage] (публичный бакет)
   │
   └──(HTTP :80: HTML, /api/movies)─────────▶ [Application Load Balancer (ALB)] ──▶ [Yandex Monium]
                                                        │                               (RPS, Latency, 5xx -> Почта)
                                                        ▼
                                              [Закрытая ВМ в VPC] (Ubuntu 24.04 + Flask + Gunicorn :8000)
                                              (без публичного IP, доступ только от ALB, выход через NAT)
                                                        │
                                                        ▼
                                              [Serverless YDB] (таблица movies, доступ по метаданным ВМ)
```

---

## 🛠 Стек технологий и версии

| Слой | Технология | Версия |
| --- | --- | --- |
| Язык и веб-фреймворк | Python, Flask | `Python 3.12`, `Flask 3.1.0` |
| WSGI-сервер | Gunicorn | `23.0.0` |
| База данных (Serverless) | Yandex Serverless YDB (`ydb` SDK) | `ydb 3.22.0` |
| Фронтенд (статика) | HTML5, CSS3, Vanilla JS, SVG | Без сторонних JS-фреймворков |
| Инфраструктура как код | Terraform, провайдер `yandex-cloud/yandex` | `Terraform >= 1.5.0`, провайдер `>= 0.130.0` |
| Инициализация ВМ | Cloud-init (`cloud-init.yaml.tftpl`) | `Ubuntu 24.04 LTS` |
| Облачные сервисы | VPC, Object Storage, ALB, Compute Cloud, Serverless YDB, Monium | Yandex Cloud |

---

## 📁 Структура репозитория

```text
new-year-cinema/
├── app/
│   ├── app.py                   # Flask-приложение, REST API и работа с YDB / локальным JSON
│   ├── requirements.txt         # Python-зависимости (Flask, Gunicorn, ydb)
│   └── templates/
│       └── index.html           # Главная страница (подключает статику через {{ static_base_url }})
├── static/
│   ├── style.css                # Оформление (винтажные билеты, анимации, гирлянда)
│   ├── app.js                   # Логика интерфейса и запросы к /api/movies
│   └── logo.svg                 # Логотип в стиле ар-деко
├── terraform/
│   ├── providers.tf             # Настройки Terraform и провайдера Yandex Cloud
│   ├── variables.tf             # Входящие переменные инфраструктуры
│   ├── terraform.tfvars.example # Шаблон переменных без секретов
│   ├── network.tf               # Сеть cinema-net, подсети, NAT-шлюз, группы безопасности
│   ├── storage.tf               # Бакет Object Storage и загрузка статики с MIME-типами
│   ├── ydb.tf                   # База данных Serverless YDB
│   ├── compute.tf               # Сервисный аккаунт и закрытая ВМ с Cloud-init
│   ├── cloud-init.yaml.tftpl    # Шаблон первичной настройки ВМ и systemd-службы
│   ├── alb.tf                   # Application Load Balancer, целевая группа и роутер
│   └── outputs.tf               # Вывод адреса сайта, бакета, внутреннего IP и YDB
├── docs/
│   ├── architecture.drawio      # Исходник схемы архитектуры
│   └── architecture.png         # Изображение схемы архитектуры
├── .gitignore                   # Исключение секретов, ключей, .tfstate и локальных БД
└── README.md                    # Документация проекта
```

---

## 🎬 Реализованный CRUD и API

Сущность: **Фильм / сеанс (`movie`)** — поля `id`, `title`, `genre`, `year`, `rating` (1–10), `mood` (заметка), `watched` (статус просмотра).

| Операция | Метод и путь | Описание |
| --- | --- | --- |
| **Create** | `POST /api/movies` | Создание нового билета-фильма |
| **Read** | `GET /api/movies` | Получение списка всех фильмов |
| **Update** | `PUT /api/movies/<id>` | Редактирование полей и отметка «Посмотрели» |
| **Delete** | `DELETE /api/movies/<id>` | Удаление фильма из коллекции |
| Healthcheck | `GET /health` | Проверка доступности для балансировщика (`200 ok`) |

---

## 💻 Вариант 1: Локальный запуск (для разработки и тестирования)

В локальном режиме (если не заданы переменные `YDB_ENDPOINT` и `YDB_DATABASE`) приложение автоматически сохраняет данные в локальный файл `app/movies.json` (исключён из Git).

### 1. Клонирование репозитория
```bash
git clone https://github.com/KozulinaNadezhda/new-year-cinema-cloud.git
cd new-year-cinema-cloud
```

### 2. Создание виртуального окружения и установка зависимостей
**Windows (PowerShell):**
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install Flask==3.1.0
```

**Linux / macOS:**
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install Flask==3.1.0
```

*(Примечание: для полного окружения можно выполнить `pip install -r app/requirements.txt`, но для локального теста достаточно `Flask==3.1.0`).*

### 3. Запуск сервера
**Windows:**
```powershell
.\.venv\Scripts\python.exe app\app.py
```

**Linux / macOS:**
```bash
python3 app/app.py
```

Откройте в браузере: **`http://127.0.0.1:8000`**

---

## ☁️ Вариант 2: Развёртывание в Yandex Cloud через Terraform

### Что понадобится заранее
1. Установленный [Terraform](https://hashicorp-releases.yandexcloud.net/terraform/) версии `>= 1.5.0` (в РФ рекомендуется настроить зеркало провайдеров `https://terraform-mirror.yandexcloud.net/` в `terraform.rc` / `.terraformrc`).
2. Установленный и авторизованный **Yandex Cloud CLI (`yc`)** с правами администратора учебного каталога.
3. Публичный SSH-ключ на локальном компьютере (например, `~/.ssh/id_ed25519.pub`).

### Входящие переменные (`terraform/variables.tf`)

| Переменная | Описание | Значение по умолчанию |
| --- | --- | --- |
| `folder_id` | Идентификатор каталога Yandex Cloud | *(обязательно)* |
| `bucket_name` | Глобально уникальное имя бакета Object Storage | *(обязательно)* |
| `default_zone` | Основная зона доступности (для ВМ и первой подсети ALB) | `ru-central1-a` |
| `secondary_zone` | Вторая зона доступности (для второй подсети ALB) | `ru-central1-d` |
| `ssh_public_key_path` | Локальный путь к публичному SSH-ключу (`.pub`) | `~/.ssh/id_ed25519.pub` |

### Безопасность и работа с секретами
* Файл состояния (`*.tfstate`), файл переменных (`terraform.tfvars`), статические ключи и приватные SSH-ключи **никогда не добавляются в репозиторий** (защищено через `.gitignore`).
* Временный IAM-токен передаётся исключительно через переменную окружения `YC_TOKEN`.
* Бэкенд-ВМ авторизуется в Serverless YDB через привязанный сервисный аккаунт (`cinema-vm-sa-32486` с ролью `ydb.editor`) и сервис метаданных — статические ключи на ВМ не сохраняются.

### Шаги развёртывания

1. Перейдите в папку `terraform` и создайте файл `terraform.tfvars` на основе шаблона:
   ```bash
   cd terraform
   cp terraform.tfvars.example terraform.tfvars
   ```
   Отредактируйте `terraform.tfvars` — укажите свой `folder_id`, уникальное имя `bucket_name` и путь к вашему публичному SSH-ключу.

2. Инициализируйте Terraform и проверьте конфигурацию:
   ```bash
   terraform init
   terraform validate
   ```

3. Передайте IAM-токен в переменную окружения и проверьте план:
   - **Windows (PowerShell):**
     ```powershell
     $env:YC_TOKEN = (yc iam create-token)
     terraform plan
     ```
   - **Linux / macOS:**
     ```bash
     export YC_TOKEN="$(yc iam create-token)"
     terraform plan
     ```

4. Разверните всю инфраструктуру одной командой:
   ```bash
   terraform apply
   ```
   Подтвердите ввод словом `yes`. После завершения (через ~3–4 минуты, пока `cloud-init` установит пакеты на ВМ) Terraform выведет:
   - `app_url` — публичный адрес сайта через балансировщик;
   - `static_bucket_url` — адрес бакета со статикой;
   - `backend_private_ip` — внутренний адрес закрытой ВМ;
   - `ydb_database_path` — путь к базе данных Serverless YDB.

5. **Удаление всех ресурсов после работы** (для экономии бюджета и квот):
   ```bash
   terraform destroy
   ```

---

## 🔒 Сетевая изоляция и группы безопасности

* **Сеть:** `cinema-net` с двумя подсетями `cinema-subnet-a` (`10.10.0.0/24`) и `cinema-subnet-d` (`10.20.0.0/24`).
* **Исходящий доступ:** обе подсети привязаны к таблице маршрутизации `cinema-egress` (`0.0.0.0/0 -> cinema-nat`), что позволяет закрытой ВМ скачивать обновления и обращаться к YDB без публичного IP.
* **Группа безопасности `cinema-alb-sg` (балансировщик):** разрешает входящий HTTP-трафик на порт `80` из интернета (`0.0.0.0/0`) и проверки состояния балансировщика (`30080`).
* **Группа безопасности `cinema-vm-sg` (бэкенд-ВМ):** разрешает входящий трафик на порт `8000` **только от `cinema-alb-sg`** и проверок состояния `loadbalancer_healthchecks`. ВМ не имеет публичного IP-адреса и полностью недоступна напрямую из интернета.

---

## 📊 Мониторинг в Yandex Monium

После развёртывания в сервисе **Yandex Monium (Monitoring)** настраивается дашборд для Application Load Balancer `cinema-alb` со следующими графиками:
1. Количество HTTP-запросов (`requests_count`);
2. Время ответа бэкенда (`latency`);
3. Ошибки `5xx`.

Настроено правило алертинга (уведомление на учебную почту при появлении ошибок `5xx` или падении доступности бэкенда) и проверено тестовое уведомление.

---

## 👥 Команда проекта

* Козулина Надежда
* Матвеева Софья