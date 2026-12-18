-- json conserva el orden de los campos; la app compara el texto de ambas copias.
alter table mi_dia.datasets alter column payload type json using payload::json;
alter table mi_dia.dataset_history alter column payload type json using payload::json;
