import json
import logging


class JsonFormatter(logging.Formatter):
    """Logs JSON sur la sortie standard (collectables par Docker / Loki / Sentry).

    RÈGLE : ne jamais logger de donnée médicale ou d'identité de patiente.
    Logger des identifiants techniques (UUID) uniquement.
    """

    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        if record.exc_info:
            payload["exc"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)
