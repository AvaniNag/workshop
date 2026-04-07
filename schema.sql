-- Supabase SQL Schema for HF Studio

-- Create a table for chat messages
create table public.chat_messages (
  id uuid default gen_random_uuid() primary key,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Turn on Row Level Security (RLS) if you want to secure the table
alter table public.chat_messages enable row level security;

-- Create an open policy to allow anonymous inserts and selects (for simple setup)
-- NOTE: In a real production app with authentication, you should restrict this!
create policy "Allow anonymous inserts"
  on public.chat_messages
  for insert
  with check (true);

create policy "Allow anonymous selects"
  on public.chat_messages
  for select
  using (true);
