from celery import shared_task

from .services import execute_scan_import


@shared_task(name="imports.process_scan_import")  # type: ignore[untyped-decorator]
def process_scan_import_task(scan_import_id: int) -> None:
    execute_scan_import(scan_import_id)
