-- Una cuenta puede quedar sin clave: la persona la crea al entrar por primera vez.
alter table mi_dia.accounts alter column pin drop not null;
