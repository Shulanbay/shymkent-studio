-- CRM interface language of each staff member (ru | kk | en). Nullable:
-- existing users keep the default (Russian). Additive, backward compatible.
ALTER TABLE "User" ADD COLUMN "uiLocale" TEXT;
