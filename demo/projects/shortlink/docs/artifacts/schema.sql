create table links (id serial primary key, slug text unique not null, target text not null);
