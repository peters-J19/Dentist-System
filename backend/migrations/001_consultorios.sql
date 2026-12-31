-- every login belongs to one consultorio and only sees that consultorio's data
begin;

create table consultorios (
  id uuid primary key default gen_random_uuid(),
  nombre varchar(100) not null,
  creado_en timestamptz not null default now()
);

create table miembros (
  user_id uuid primary key references auth.users (id) on delete cascade,
  consultorio_id uuid not null references consultorios (id)
);

-- everything that already exists goes to the test consultorio
insert into consultorios (nombre) values ('Pruebas');
insert into miembros select u.id, c.id from auth.users u, consultorios c;

-- no cascade from consultorios: one with data can't be deleted by accident
alter table pacientes add column consultorio_id uuid references consultorios (id);
alter table citas add column consultorio_id uuid references consultorios (id);
alter table categorias add column consultorio_id uuid references consultorios (id);

update pacientes set consultorio_id = (select id from consultorios);
update citas set consultorio_id = (select id from consultorios);
update categorias set consultorio_id = (select id from consultorios);

alter table pacientes alter column consultorio_id set not null;
alter table citas alter column consultorio_id set not null;
alter table categorias alter column consultorio_id set not null;

-- the two-column keys stop a cita pointing into another consultorio
alter table citas drop constraint citas_categoria_fk;
alter table citas drop constraint citas_id_pac_fkey;
alter table categorias drop constraint categorias_pkey;
alter table categorias add primary key (consultorio_id, id_categoria);
alter table pacientes add constraint pacientes_consultorio_id_pac unique (consultorio_id, id_pac);
alter table citas add constraint citas_categoria_fk foreign key (consultorio_id, categoria)
  references categorias (consultorio_id, id_categoria) on update cascade on delete restrict;
alter table citas add constraint citas_paciente_fk foreign key (consultorio_id, id_pac)
  references pacientes (consultorio_id, id_pac) on delete cascade;

create index citas_consultorio_inicio on citas (consultorio_id, inicio);

-- only the backend touches these tables; the public supabase key gets nothing
alter table consultorios enable row level security;
alter table miembros enable row level security;
alter table pacientes enable row level security;
alter table citas enable row level security;
alter table categorias enable row level security;
revoke all on consultorios, miembros, pacientes, citas, categorias from anon, authenticated;

commit;
