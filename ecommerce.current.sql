--
-- PostgreSQL database dump
--


-- Dumped from database version 16.15 (Debian 16.15-1.pgdg13+2)
-- Dumped by pg_dump version 16.15 (Debian 16.15-1.pgdg13+2)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: update_updatedat_column(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_updatedat_column() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updatedat = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: addresses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.addresses (
    addressid integer NOT NULL,
    userid integer NOT NULL,
    addresstype character varying(4) NOT NULL,
    username character varying(64) NOT NULL,
    contactnumber character varying(20) NOT NULL,
    addressline1 character varying(128) NOT NULL,
    addressline2 character varying(128),
    city character varying(60) NOT NULL,
    state character varying(64) NOT NULL,
    country character varying(56) NOT NULL,
    postalcode character varying(12) NOT NULL,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_default boolean NOT NULL,
    deleted_at timestamp with time zone
);


--
-- Name: addresses_addressid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.addresses_addressid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: addresses_addressid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.addresses_addressid_seq OWNED BY public.addresses.addressid;


--
-- Name: admin_audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.admin_audit_log (
    auditid integer NOT NULL,
    admin_id integer,
    method character varying(10) NOT NULL,
    path text NOT NULL,
    status integer NOT NULL,
    body jsonb,
    ip character varying(64),
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: admin_audit_log_auditid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.admin_audit_log_auditid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: admin_audit_log_auditid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.admin_audit_log_auditid_seq OWNED BY public.admin_audit_log.auditid;


--
-- Name: articles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.articles (
    article_id integer NOT NULL,
    category character varying(24),
    title character varying(255) NOT NULL,
    imglink character varying(255),
    imgalt character varying(255),
    author character varying(100) NOT NULL,
    published_date timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    content text
);


--
-- Name: articles_article_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.articles_article_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: articles_article_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.articles_article_id_seq OWNED BY public.articles.article_id;


--
-- Name: banners; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.banners (
    bannerid integer NOT NULL,
    toptitle character varying(255) NOT NULL,
    middletitle character varying(255) NOT NULL,
    bottomtitle character varying(255) NOT NULL,
    imglink character varying(255) NOT NULL,
    startprice numeric(10,2) NOT NULL,
    buttontitle character varying(255) NOT NULL,
    redirect_link character varying(255) DEFAULT ''::character varying,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    active boolean DEFAULT true NOT NULL
);


--
-- Name: banners_bannerid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.banners_bannerid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: banners_bannerid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.banners_bannerid_seq OWNED BY public.banners.bannerid;


--
-- Name: brands; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.brands (
    brandid integer NOT NULL,
    name character varying(80) NOT NULL,
    slug character varying(90) NOT NULL,
    description text,
    featured boolean DEFAULT false NOT NULL,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: brands_brandid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.brands_brandid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: brands_brandid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.brands_brandid_seq OWNED BY public.brands.brandid;


--
-- Name: cart_reminders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cart_reminders (
    userid integer NOT NULL,
    sent_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: cartitems; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cartitems (
    cartitemid integer NOT NULL,
    userid integer,
    productid integer,
    quantity integer NOT NULL,
    sizeid integer,
    colorid integer,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: cartitems_cartitemid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.cartitems_cartitemid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: cartitems_cartitemid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.cartitems_cartitemid_seq OWNED BY public.cartitems.cartitemid;


--
-- Name: categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.categories (
    categoryid integer NOT NULL,
    name character varying(50) NOT NULL,
    slug character varying(100) NOT NULL,
    maincategory character varying(15)
);


--
-- Name: categories_categoryid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.categories_categoryid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: categories_categoryid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.categories_categoryid_seq OWNED BY public.categories.categoryid;


--
-- Name: checkout_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.checkout_sessions (
    intent_id character varying(255) NOT NULL,
    userid integer NOT NULL,
    items jsonb NOT NULL,
    coupon_code character varying(50),
    pricing jsonb NOT NULL,
    source character varying(10) NOT NULL,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    gift_code character varying(100),
    currency character(3),
    fx_rate numeric(18,8),
    charge_minor bigint,
    CONSTRAINT checkout_sessions_source_check CHECK (((source)::text = ANY (ARRAY[('product'::character varying)::text, ('cart'::character varying)::text])))
);


--
-- Name: collection_products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.collection_products (
    collectionid integer NOT NULL,
    productid integer NOT NULL
);


--
-- Name: collections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.collections (
    collectionid integer NOT NULL,
    name character varying(80) NOT NULL,
    slug character varying(90) NOT NULL,
    description text,
    active boolean DEFAULT true NOT NULL,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: collections_collectionid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.collections_collectionid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: collections_collectionid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.collections_collectionid_seq OWNED BY public.collections.collectionid;


--
-- Name: contact_queries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contact_queries (
    queryid integer NOT NULL,
    name character varying(255),
    email character varying(255),
    number character varying(20),
    method character varying(20),
    message text,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    handled_at timestamp without time zone,
    mail_status character varying(10)
);


--
-- Name: contact_queries_queryid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.contact_queries_queryid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: contact_queries_queryid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.contact_queries_queryid_seq OWNED BY public.contact_queries.queryid;


--
-- Name: conversation_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.conversation_messages (
    messageid integer NOT NULL,
    conversationid integer NOT NULL,
    sender character varying(10) NOT NULL,
    body text NOT NULL,
    createdat timestamp with time zone DEFAULT now() NOT NULL,
    image character varying(255),
    CONSTRAINT conversation_messages_sender_check CHECK (((sender)::text = ANY (ARRAY[('customer'::character varying)::text, ('seller'::character varying)::text, ('admin'::character varying)::text])))
);


--
-- Name: conversation_messages_messageid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.conversation_messages_messageid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: conversation_messages_messageid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.conversation_messages_messageid_seq OWNED BY public.conversation_messages.messageid;


--
-- Name: conversations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.conversations (
    conversationid integer NOT NULL,
    userid integer NOT NULL,
    seller_id integer NOT NULL,
    productid integer,
    orderid integer,
    subject character varying(200) NOT NULL,
    createdat timestamp with time zone DEFAULT now() NOT NULL,
    last_message_at timestamp with time zone DEFAULT now() NOT NULL,
    customer_unread integer DEFAULT 0 NOT NULL,
    seller_unread integer DEFAULT 0 NOT NULL,
    closed_at timestamp with time zone
);


--
-- Name: conversations_conversationid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.conversations_conversationid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: conversations_conversationid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.conversations_conversationid_seq OWNED BY public.conversations.conversationid;


--
-- Name: coupons; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.coupons (
    couponid integer NOT NULL,
    code character varying(50) NOT NULL,
    description text,
    discountpercentage numeric(5,2),
    maxdiscountamount numeric(10,2),
    minpurchaseamount numeric(10,2),
    validfrom timestamp without time zone,
    validuntil timestamp without time zone,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    active boolean DEFAULT true NOT NULL,
    is_public boolean DEFAULT false NOT NULL,
    free_shipping boolean DEFAULT false NOT NULL,
    usage_limit integer,
    used_count integer DEFAULT 0 NOT NULL,
    seller_id integer
);


--
-- Name: coupons_couponid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.coupons_couponid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: coupons_couponid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.coupons_couponid_seq OWNED BY public.coupons.couponid;


--
-- Name: currencies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.currencies (
    code character(3) NOT NULL,
    name character varying(60) NOT NULL,
    rate numeric(18,8) NOT NULL,
    decimals smallint DEFAULT 2 NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    source character varying(10) DEFAULT 'manual'::character varying NOT NULL,
    CONSTRAINT currencies_decimals_check CHECK ((decimals = ANY (ARRAY[0, 2]))),
    CONSTRAINT currencies_rate_check CHECK ((rate > (0)::numeric))
);


--
-- Name: deals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.deals (
    dealid integer NOT NULL,
    productid integer NOT NULL,
    end_time timestamp without time zone NOT NULL,
    sold integer,
    available integer
);


--
-- Name: deals_dealid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.deals_dealid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: deals_dealid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.deals_dealid_seq OWNED BY public.deals.dealid;


--
-- Name: email_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_log (
    emailid integer NOT NULL,
    recipient character varying(255) NOT NULL,
    template character varying(50) NOT NULL,
    subject character varying(255) NOT NULL,
    status character varying(10) NOT NULL,
    error text,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    payload jsonb,
    attempts integer DEFAULT 1 NOT NULL,
    next_retry_at timestamp with time zone,
    CONSTRAINT email_log_status_check CHECK (((status)::text = ANY (ARRAY[('sent'::character varying)::text, ('failed'::character varying)::text, ('skipped'::character varying)::text])))
);


--
-- Name: email_log_emailid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.email_log_emailid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: email_log_emailid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.email_log_emailid_seq OWNED BY public.email_log.emailid;


--
-- Name: giftcards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.giftcards (
    cardid integer NOT NULL,
    cardname character varying(255) NOT NULL,
    cardcode character varying(100) NOT NULL,
    description text,
    balance numeric(10,2) NOT NULL,
    currency character varying(10) NOT NULL,
    expirydate date NOT NULL,
    recipientname character varying(100),
    recipientemail character varying(100),
    sendername character varying(100),
    senderemail character varying(100),
    message text,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    status character varying(50) DEFAULT 'Active'::character varying,
    CONSTRAINT giftcards_balance_nonneg CHECK ((balance >= (0)::numeric))
);


--
-- Name: giftcards_cardid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.giftcards_cardid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: giftcards_cardid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.giftcards_cardid_seq OWNED BY public.giftcards.cardid;


--
-- Name: newsletter_subscribers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.newsletter_subscribers (
    subscriberid integer NOT NULL,
    email character varying(128) NOT NULL,
    subscribed_at timestamp with time zone DEFAULT now() NOT NULL,
    unsubscribed_at timestamp with time zone
);


--
-- Name: newsletter_subscribers_subscriberid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.newsletter_subscribers_subscriberid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: newsletter_subscribers_subscriberid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.newsletter_subscribers_subscriberid_seq OWNED BY public.newsletter_subscribers.subscriberid;


--
-- Name: order_status_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_status_history (
    historyid integer NOT NULL,
    orderid integer NOT NULL,
    status character varying(50) NOT NULL,
    note text,
    changed_by integer,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    internal boolean DEFAULT false NOT NULL
);


--
-- Name: order_status_history_historyid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.order_status_history_historyid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: order_status_history_historyid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.order_status_history_historyid_seq OWNED BY public.order_status_history.historyid;


--
-- Name: orderitems; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orderitems (
    orderitemid integer NOT NULL,
    orderid integer,
    productid integer,
    quantity integer,
    shippingid integer,
    paymentid integer,
    colorid integer,
    sizeid integer,
    unit_price numeric(10,2),
    seller_id integer,
    commission_percent numeric(5,2),
    seller_earning numeric(10,2) DEFAULT 0 NOT NULL,
    fulfilment_status character varying(12) DEFAULT 'Pending'::character varying NOT NULL,
    tracking_number character varying(100),
    carrier character varying(30),
    shipped_at timestamp with time zone,
    delivered_at timestamp with time zone,
    cancel_reason character varying(200),
    CONSTRAINT orderitems_fulfilment_status_check CHECK (((fulfilment_status)::text = ANY (ARRAY[('Pending'::character varying)::text, ('Shipped'::character varying)::text, ('Delivered'::character varying)::text, ('Cancelled'::character varying)::text])))
);


--
-- Name: orderitems_orderitemid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.orderitems_orderitemid_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: orderitems_orderitemid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.orderitems_orderitemid_seq OWNED BY public.orderitems.orderitemid;


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    orderid integer NOT NULL,
    userid integer,
    totalamount numeric(10,2) NOT NULL,
    orderstatus character varying(50) DEFAULT 'Pending'::character varying,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    order_code character varying(4),
    subtotal numeric(10,2),
    discount_amount numeric(10,2) DEFAULT 0 NOT NULL,
    tax_amount numeric(10,2) DEFAULT 0 NOT NULL,
    coupon_code character varying(50),
    cancelled_at timestamp without time zone,
    delivered_at timestamp without time zone,
    contact_email character varying(128),
    gift_card_id integer,
    gift_card_amount numeric(10,2) DEFAULT 0 NOT NULL,
    gift_restored boolean DEFAULT false NOT NULL,
    CONSTRAINT orders_status_check CHECK (((orderstatus)::text = ANY (ARRAY[('Pending'::character varying)::text, ('Confirmed'::character varying)::text, ('Processing'::character varying)::text, ('Shipped'::character varying)::text, ('Delivered'::character varying)::text, ('Cancelled'::character varying)::text, ('Failed'::character varying)::text, ('Refunded'::character varying)::text])))
);


--
-- Name: orders_orderid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.orders_orderid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: orders_orderid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.orders_orderid_seq OWNED BY public.orders.orderid;


--
-- Name: payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payments (
    paymentid integer NOT NULL,
    orderid integer,
    paymentmethod character varying(100),
    paymentstatus character varying(50) DEFAULT 'Pending'::character varying,
    amount numeric(10,2) NOT NULL,
    transactionid character varying(100),
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    billingaddress integer,
    paymentgateway_id character varying(255),
    refunded_amount numeric(10,2) DEFAULT 0 NOT NULL,
    item_refunded numeric(10,2) DEFAULT 0 NOT NULL,
    currency character(3),
    fx_rate numeric(18,8),
    charge_minor bigint,
    refunded_charge_minor bigint DEFAULT 0 NOT NULL
);


--
-- Name: payments_paymentid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.payments_paymentid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payments_paymentid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.payments_paymentid_seq OWNED BY public.payments.paymentid;


--
-- Name: product_variants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_variants (
    variantid integer NOT NULL,
    productid integer NOT NULL,
    colorid integer NOT NULL,
    sizeid integer NOT NULL,
    stock integer,
    price numeric(10,2),
    CONSTRAINT product_variants_has_value CHECK (((stock IS NOT NULL) OR (price IS NOT NULL))),
    CONSTRAINT product_variants_price_check CHECK (((price IS NULL) OR (price >= (0)::numeric))),
    CONSTRAINT product_variants_stock_check CHECK ((stock >= 0))
);


--
-- Name: product_variants_variantid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.product_variants_variantid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: product_variants_variantid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.product_variants_variantid_seq OWNED BY public.product_variants.variantid;


--
-- Name: productcolors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.productcolors (
    colorid integer NOT NULL,
    productid integer,
    colorname character varying(50) NOT NULL,
    colorclass character varying(50),
    stock integer,
    CONSTRAINT productcolors_stock_check CHECK (((stock IS NULL) OR (stock >= 0)))
);


--
-- Name: productcolors_colorid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.productcolors_colorid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: productcolors_colorid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.productcolors_colorid_seq OWNED BY public.productcolors.colorid;


--
-- Name: productimages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.productimages (
    imageid integer NOT NULL,
    productid integer,
    imglink character varying(255) NOT NULL,
    imgalt character varying(255),
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    isprimary boolean
);


--
-- Name: productimages_imageid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.productimages_imageid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: productimages_imageid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.productimages_imageid_seq OWNED BY public.productimages.imageid;


--
-- Name: productparams; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.productparams (
    productid integer NOT NULL,
    issale boolean,
    isnew boolean,
    isdiscount boolean,
    stars double precision,
    views integer DEFAULT 0,
    sold integer DEFAULT 0,
    rating integer DEFAULT 0
);


--
-- Name: productparams_productid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.productparams_productid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: productparams_productid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.productparams_productid_seq OWNED BY public.productparams.productid;


--
-- Name: products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.products (
    productid integer NOT NULL,
    title character varying(255) NOT NULL,
    description text,
    categoryid integer,
    price numeric(10,2) NOT NULL,
    discount numeric(10,2),
    stock integer NOT NULL,
    tags character varying(255),
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    imgid character varying(50),
    seller_id integer,
    archived_at timestamp without time zone,
    archive_reason character varying(20),
    brandid integer,
    return_window_days integer,
    final_sale boolean DEFAULT false NOT NULL,
    tax_class character varying(10) DEFAULT 'standard'::character varying NOT NULL,
    CONSTRAINT products_return_window_days_check CHECK (((return_window_days IS NULL) OR ((return_window_days >= 0) AND (return_window_days <= 365)))),
    CONSTRAINT products_stock_nonneg CHECK ((stock >= 0)),
    CONSTRAINT products_tax_class_check CHECK (((tax_class)::text = ANY ((ARRAY['standard'::character varying, 'reduced'::character varying, 'zero'::character varying])::text[])))
);


--
-- Name: products_productid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.products_productid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: products_productid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.products_productid_seq OWNED BY public.products.productid;


--
-- Name: productsizes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.productsizes (
    sizeid integer NOT NULL,
    productid integer,
    sizename character varying(10) NOT NULL,
    instock boolean NOT NULL,
    stock integer,
    CONSTRAINT productsizes_stock_check CHECK (((stock IS NULL) OR (stock >= 0)))
);


--
-- Name: productsizes_sizeid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.productsizes_sizeid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: productsizes_sizeid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.productsizes_sizeid_seq OWNED BY public.productsizes.sizeid;


--
-- Name: return_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.return_requests (
    returnid integer NOT NULL,
    orderid integer NOT NULL,
    userid integer NOT NULL,
    reason text NOT NULL,
    status character varying(20) DEFAULT 'Requested'::character varying NOT NULL,
    admin_note text,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT return_requests_status_check CHECK (((status)::text = ANY (ARRAY[('Requested'::character varying)::text, ('Approved'::character varying)::text, ('Rejected'::character varying)::text, ('Received'::character varying)::text, ('Refunded'::character varying)::text])))
);


--
-- Name: return_requests_returnid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.return_requests_returnid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: return_requests_returnid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.return_requests_returnid_seq OWNED BY public.return_requests.returnid;


--
-- Name: return_seller_notes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.return_seller_notes (
    returnid integer NOT NULL,
    seller_id integer NOT NULL,
    decision character varying(10) NOT NULL,
    note text,
    createdat timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT return_seller_notes_decision_check CHECK (((decision)::text = ANY (ARRAY[('Agree'::character varying)::text, ('Disagree'::character varying)::text])))
);


--
-- Name: reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reviews (
    reviewid integer NOT NULL,
    userid integer NOT NULL,
    productid integer NOT NULL,
    rating double precision NOT NULL,
    comment text,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    title character varying(50) NOT NULL,
    CONSTRAINT reviews_rating_check CHECK (((rating >= (1)::double precision) AND (rating <= (5)::double precision)))
);


--
-- Name: reviews_reviewid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.reviews_reviewid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: reviews_reviewid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.reviews_reviewid_seq OWNED BY public.reviews.reviewid;


--
-- Name: savedpaymentcards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.savedpaymentcards (
    cardid integer NOT NULL,
    userid integer NOT NULL,
    cardnumber character varying(16) NOT NULL,
    cardholdername character varying(100) NOT NULL,
    expirymonth integer NOT NULL,
    expiryyear integer NOT NULL,
    cardtype character varying(50),
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: savedpaymentcards_cardid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.savedpaymentcards_cardid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: savedpaymentcards_cardid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.savedpaymentcards_cardid_seq OWNED BY public.savedpaymentcards.cardid;


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    name text NOT NULL,
    applied_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: search_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.search_log (
    searchid bigint NOT NULL,
    term character varying(100) NOT NULL,
    results integer NOT NULL,
    createdat timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: search_log_searchid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.search_log_searchid_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: search_log_searchid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.search_log_searchid_seq OWNED BY public.search_log.searchid;


--
-- Name: seller_payouts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.seller_payouts (
    payoutid integer NOT NULL,
    seller_id integer NOT NULL,
    amount numeric(12,2) NOT NULL,
    method character varying(40) NOT NULL,
    reference character varying(120),
    note text,
    created_by integer,
    createdat timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT seller_payouts_amount_check CHECK ((amount > (0)::numeric))
);


--
-- Name: seller_payouts_payoutid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.seller_payouts_payoutid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: seller_payouts_payoutid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.seller_payouts_payoutid_seq OWNED BY public.seller_payouts.payoutid;


--
-- Name: sellers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sellers (
    seller_id integer NOT NULL,
    name character varying(100),
    email character varying(100),
    password character varying(255),
    phone_number character varying(20),
    company_name character varying(255),
    tax_id character varying(50),
    registration_number character varying(50),
    store_url character varying(255),
    business_description text,
    profile_image_url character varying(255),
    join_date date,
    rating numeric(3,2),
    addressline1 character varying(255),
    addressline2 character varying(255),
    city character varying(100),
    state character varying(100),
    country character varying(100),
    postalcode character varying(20),
    userid integer,
    status character varying(12) DEFAULT 'approved'::character varying NOT NULL,
    commission_percent numeric(5,2),
    payout_details text,
    applied_at timestamp with time zone DEFAULT now(),
    decided_at timestamp with time zone,
    decision_note text,
    stripe_account_id character varying(64),
    stripe_ready boolean DEFAULT false NOT NULL,
    banner_url character varying(500),
    tagline character varying(160),
    shipping_policy text,
    return_policy text,
    terms_accepted_at timestamp with time zone,
    shipping_rate numeric(8,2),
    free_shipping_over numeric(10,2),
    CONSTRAINT sellers_commission_percent_check CHECK (((commission_percent IS NULL) OR ((commission_percent >= (0)::numeric) AND (commission_percent <= (100)::numeric)))),
    CONSTRAINT sellers_free_shipping_over_check CHECK (((free_shipping_over IS NULL) OR (free_shipping_over >= (0)::numeric))),
    CONSTRAINT sellers_shipping_rate_check CHECK (((shipping_rate IS NULL) OR (shipping_rate >= (0)::numeric))),
    CONSTRAINT sellers_status_check CHECK (((status)::text = ANY (ARRAY[('pending'::character varying)::text, ('approved'::character varying)::text, ('rejected'::character varying)::text, ('suspended'::character varying)::text, ('closed'::character varying)::text])))
);


--
-- Name: sellers_seller_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.sellers_seller_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: sellers_seller_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.sellers_seller_id_seq OWNED BY public.sellers.seller_id;


--
-- Name: settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.settings (
    key character varying(50) NOT NULL,
    value text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: shipping; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shipping (
    shippingid integer NOT NULL,
    orderid integer,
    addressid integer,
    shippingmethod character varying(100),
    shippingcost numeric(10,2),
    trackingnumber character varying(100),
    shippedat timestamp without time zone,
    deliveredat timestamp without time zone,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    carrier character varying(30)
);


--
-- Name: shipping_rates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shipping_rates (
    rateid integer NOT NULL,
    country character varying(56) NOT NULL,
    label character varying(100),
    rate numeric(10,2) NOT NULL,
    free_over numeric(10,2),
    active boolean DEFAULT true NOT NULL,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT shipping_rates_free_over_check CHECK (((free_over IS NULL) OR (free_over >= (0)::numeric))),
    CONSTRAINT shipping_rates_rate_check CHECK ((rate >= (0)::numeric))
);


--
-- Name: shipping_rates_rateid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.shipping_rates_rateid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: shipping_rates_rateid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.shipping_rates_rateid_seq OWNED BY public.shipping_rates.rateid;


--
-- Name: shipping_shippingid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.shipping_shippingid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: shipping_shippingid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.shipping_shippingid_seq OWNED BY public.shipping.shippingid;


--
-- Name: stripe_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stripe_events (
    event_id character varying(255) NOT NULL,
    type character varying(100) NOT NULL,
    processed_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: usercoupons; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.usercoupons (
    usercouponid integer NOT NULL,
    userid integer NOT NULL,
    couponid integer NOT NULL,
    usedat timestamp without time zone,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: usercoupons_usercouponid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.usercoupons_usercouponid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: usercoupons_usercouponid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.usercoupons_usercouponid_seq OWNED BY public.usercoupons.usercouponid;


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    userid integer NOT NULL,
    username character varying(64) NOT NULL,
    email character varying(128) NOT NULL,
    password character varying(255) NOT NULL,
    mobile_number character varying(20) NOT NULL,
    dob character varying(10) NOT NULL,
    creation_ip inet,
    role character varying(50) DEFAULT 'customer'::character varying,
    createdat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updatedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    update_ip inet,
    otp character varying(32),
    promotional boolean,
    token_version integer DEFAULT 0 NOT NULL,
    otp_attempts integer DEFAULT 0 NOT NULL,
    email_verified_at timestamp without time zone,
    email_verify_hash character varying(64),
    email_verify_expires timestamp without time zone,
    deleted_at timestamp without time zone,
    is_guest boolean DEFAULT false NOT NULL,
    guest_contact_email character varying(128),
    signup_unconfirmed boolean DEFAULT false NOT NULL,
    disabled_at timestamp with time zone,
    totp_secret text,
    totp_pending text,
    totp_enabled_at timestamp with time zone,
    totp_last_step bigint,
    totp_recovery text[],
    stripe_customer_id character varying(64)
);


--
-- Name: users_userid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_userid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_userid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_userid_seq OWNED BY public.users.userid;


--
-- Name: wishlist_shares; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wishlist_shares (
    userid integer NOT NULL,
    token character varying(40) NOT NULL,
    createdat timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: wishlistitems; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wishlistitems (
    wishlistitemid integer NOT NULL,
    userid integer NOT NULL,
    productid integer NOT NULL,
    addedat timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: wishlistitems_wishlistitemid_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.wishlistitems_wishlistitemid_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: wishlistitems_wishlistitemid_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.wishlistitems_wishlistitemid_seq OWNED BY public.wishlistitems.wishlistitemid;


--
-- Name: addresses addressid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.addresses ALTER COLUMN addressid SET DEFAULT nextval('public.addresses_addressid_seq'::regclass);


--
-- Name: admin_audit_log auditid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_audit_log ALTER COLUMN auditid SET DEFAULT nextval('public.admin_audit_log_auditid_seq'::regclass);


--
-- Name: articles article_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.articles ALTER COLUMN article_id SET DEFAULT nextval('public.articles_article_id_seq'::regclass);


--
-- Name: banners bannerid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.banners ALTER COLUMN bannerid SET DEFAULT nextval('public.banners_bannerid_seq'::regclass);


--
-- Name: brands brandid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.brands ALTER COLUMN brandid SET DEFAULT nextval('public.brands_brandid_seq'::regclass);


--
-- Name: cartitems cartitemid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cartitems ALTER COLUMN cartitemid SET DEFAULT nextval('public.cartitems_cartitemid_seq'::regclass);


--
-- Name: categories categoryid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories ALTER COLUMN categoryid SET DEFAULT nextval('public.categories_categoryid_seq'::regclass);


--
-- Name: collections collectionid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collections ALTER COLUMN collectionid SET DEFAULT nextval('public.collections_collectionid_seq'::regclass);


--
-- Name: contact_queries queryid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_queries ALTER COLUMN queryid SET DEFAULT nextval('public.contact_queries_queryid_seq'::regclass);


--
-- Name: conversation_messages messageid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversation_messages ALTER COLUMN messageid SET DEFAULT nextval('public.conversation_messages_messageid_seq'::regclass);


--
-- Name: conversations conversationid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations ALTER COLUMN conversationid SET DEFAULT nextval('public.conversations_conversationid_seq'::regclass);


--
-- Name: coupons couponid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coupons ALTER COLUMN couponid SET DEFAULT nextval('public.coupons_couponid_seq'::regclass);


--
-- Name: deals dealid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deals ALTER COLUMN dealid SET DEFAULT nextval('public.deals_dealid_seq'::regclass);


--
-- Name: email_log emailid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_log ALTER COLUMN emailid SET DEFAULT nextval('public.email_log_emailid_seq'::regclass);


--
-- Name: giftcards cardid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.giftcards ALTER COLUMN cardid SET DEFAULT nextval('public.giftcards_cardid_seq'::regclass);


--
-- Name: newsletter_subscribers subscriberid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.newsletter_subscribers ALTER COLUMN subscriberid SET DEFAULT nextval('public.newsletter_subscribers_subscriberid_seq'::regclass);


--
-- Name: order_status_history historyid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_status_history ALTER COLUMN historyid SET DEFAULT nextval('public.order_status_history_historyid_seq'::regclass);


--
-- Name: orderitems orderitemid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orderitems ALTER COLUMN orderitemid SET DEFAULT nextval('public.orderitems_orderitemid_seq'::regclass);


--
-- Name: orders orderid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders ALTER COLUMN orderid SET DEFAULT nextval('public.orders_orderid_seq'::regclass);


--
-- Name: payments paymentid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments ALTER COLUMN paymentid SET DEFAULT nextval('public.payments_paymentid_seq'::regclass);


--
-- Name: product_variants variantid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_variants ALTER COLUMN variantid SET DEFAULT nextval('public.product_variants_variantid_seq'::regclass);


--
-- Name: productcolors colorid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.productcolors ALTER COLUMN colorid SET DEFAULT nextval('public.productcolors_colorid_seq'::regclass);


--
-- Name: productimages imageid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.productimages ALTER COLUMN imageid SET DEFAULT nextval('public.productimages_imageid_seq'::regclass);


--
-- Name: productparams productid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.productparams ALTER COLUMN productid SET DEFAULT nextval('public.productparams_productid_seq'::regclass);


--
-- Name: products productid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products ALTER COLUMN productid SET DEFAULT nextval('public.products_productid_seq'::regclass);


--
-- Name: productsizes sizeid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.productsizes ALTER COLUMN sizeid SET DEFAULT nextval('public.productsizes_sizeid_seq'::regclass);


--
-- Name: return_requests returnid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.return_requests ALTER COLUMN returnid SET DEFAULT nextval('public.return_requests_returnid_seq'::regclass);


--
-- Name: reviews reviewid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews ALTER COLUMN reviewid SET DEFAULT nextval('public.reviews_reviewid_seq'::regclass);


--
-- Name: savedpaymentcards cardid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.savedpaymentcards ALTER COLUMN cardid SET DEFAULT nextval('public.savedpaymentcards_cardid_seq'::regclass);


--
-- Name: search_log searchid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.search_log ALTER COLUMN searchid SET DEFAULT nextval('public.search_log_searchid_seq'::regclass);


--
-- Name: seller_payouts payoutid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_payouts ALTER COLUMN payoutid SET DEFAULT nextval('public.seller_payouts_payoutid_seq'::regclass);


--
-- Name: sellers seller_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sellers ALTER COLUMN seller_id SET DEFAULT nextval('public.sellers_seller_id_seq'::regclass);


--
-- Name: shipping shippingid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipping ALTER COLUMN shippingid SET DEFAULT nextval('public.shipping_shippingid_seq'::regclass);


--
-- Name: shipping_rates rateid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipping_rates ALTER COLUMN rateid SET DEFAULT nextval('public.shipping_rates_rateid_seq'::regclass);


--
-- Name: usercoupons usercouponid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usercoupons ALTER COLUMN usercouponid SET DEFAULT nextval('public.usercoupons_usercouponid_seq'::regclass);


--
-- Name: users userid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN userid SET DEFAULT nextval('public.users_userid_seq'::regclass);


--
-- Name: wishlistitems wishlistitemid; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wishlistitems ALTER COLUMN wishlistitemid SET DEFAULT nextval('public.wishlistitems_wishlistitemid_seq'::regclass);


--
-- Data for Name: addresses; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.addresses (addressid, userid, addresstype, username, contactnumber, addressline1, addressline2, city, state, country, postalcode, createdat, updatedat, is_default, deleted_at) VALUES (49256814, 666574596, 'HOME', 'Random Guy', '2226701812', '4, Chandan, 1 St Floor Railway Soc', 'Irla, Opp Pappilon Hotel, Vile Parle (west)', 'Mumbai', 'Maharastra', 'India', '400054', '2024-06-19 18:41:01.082378', '2024-07-16 16:55:48.198806', true, NULL);


--
-- Data for Name: admin_audit_log; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: articles; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.articles (article_id, category, title, imglink, imgalt, author, published_date, content) VALUES (1, 'Fashion', 'Clothes Retail KPIs 2021 Guide for Clothes Executives', '/assets/images/blog-1.jpg', 'girls', 'Avery Thompson', '2024-06-28 00:18:56.133959', 'In the dynamic world of fashion retail, understanding and leveraging key performance indicators (KPIs) is crucial for driving success. The "Clothes Retail KPIs 2021 Guide for Clothes Executives" offers a comprehensive overview of the most critical metrics that industry leaders should monitor. This guide delves into the intricacies of sales performance, inventory management, customer engagement, and digital transformation. By examining real-world case studies and industry trends, executives will gain actionable insights to enhance their strategic decision-making, optimize operations, and ultimately, boost profitability in an increasingly competitive market. Whether you are navigating the complexities of e-commerce or managing a chain of brick-and-mortar stores, this guide equips you with the knowledge to stay ahead in the ever-evolving apparel sector.');
INSERT INTO public.articles (article_id, category, title, imglink, imgalt, author, published_date, content) VALUES (2, 'Clothes', 'Curbside fashion Trends: How to Win the Pickup Battle', '/assets/images/blog-2.jpg', 'girls', 'Jordan Blake', '2024-06-28 00:20:47.159632', 'In today s fast-paced retail environment, curbside pickup has emerged as a game-changer, blending convenience with style. "Curbside Fashion Trends: How to Win the Pickup Battle" provides an in-depth look at how fashion retailers can capitalize on this growing trend. This guide explores the latest curbside fashion trends, from streamlined logistics and seamless customer experiences to innovative marketing strategies. With expert insights and practical tips, retailers will learn how to enhance their curbside services, attract more customers, and stand out in a competitive market. Whether you’re a boutique owner or part of a large retail chain, this guide is your key to mastering the curbside pickup battle and driving your business forward.');
INSERT INTO public.articles (article_id, category, title, imglink, imgalt, author, published_date, content) VALUES (3, 'Shoes', 'EBT vendors: Claim Your Share of SNAP Online Revenue', '/assets/images/blog-3.jpg', 'girls', 'Morgan Ellis', '2024-06-28 00:22:31.716156', 'With the digital transformation of the Supplemental Nutrition Assistance Program (SNAP), EBT vendors have a unique opportunity to tap into a growing market. "EBT Vendors: Claim Your Share of SNAP Online Revenue" is an essential guide for vendors looking to expand their reach and boost their revenue through online SNAP transactions. This comprehensive resource covers everything from regulatory requirements and technical integrations to marketing strategies and customer engagement tactics. By following the insights and best practices outlined in this guide, EBT vendors can streamline their operations, enhance user experiences, and effectively capture a larger share of the SNAP online market. Whether you re a seasoned vendor or new to the SNAP ecosystem, this guide will equip you with the tools and knowledge to succeed in the digital landscape.');
INSERT INTO public.articles (article_id, category, title, imglink, imgalt, author, published_date, content) VALUES (4, 'Electronics', 'Curbside Fashion Trends: How to Win the Pickup Battle', '/assets/images/blog-4.jpg', 'girls', 'Taylor Reed', '2024-06-28 00:24:00.659415', 'As consumers increasingly turn to convenient shopping options, curbside pickup has become a crucial aspect of the retail experience. "Curbside Fashion Trends: How to Win the Pickup Battle" offers a detailed analysis of how fashion retailers can excel in this competitive space. This guide highlights the latest trends in curbside fashion, effective strategies for optimizing pickup processes, and ways to enhance customer satisfaction. By implementing the expert advice and innovative solutions presented, retailers can streamline their operations, boost sales, and create a loyal customer base. Whether you re managing a small boutique or a large retail chain, this guide is your roadmap to mastering the curbside pickup trend and achieving sustained success.');


--
-- Data for Name: banners; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.banners (bannerid, toptitle, middletitle, bottomtitle, imglink, startprice, buttontitle, redirect_link, createdat, updatedat, active) VALUES (1, 'Trending Item', 'Women Latest Fashion Sale', 'starting at $', '/assets/images/banner-1.jpg', 20.00, 'Shop Now', '/', '2024-07-10 00:54:06.964031', '2024-07-10 00:54:46.986899', true);
INSERT INTO public.banners (bannerid, toptitle, middletitle, bottomtitle, imglink, startprice, buttontitle, redirect_link, createdat, updatedat, active) VALUES (2, 'Trending Accessories', 'Modern Sunglasses', 'starting at $', '/assets/images/banner-2.jpg', 15.00, 'Shop Now', '/', '2024-07-10 00:54:06.964031', '2024-07-10 00:54:46.986899', true);
INSERT INTO public.banners (bannerid, toptitle, middletitle, bottomtitle, imglink, startprice, buttontitle, redirect_link, createdat, updatedat, active) VALUES (3, 'Sale Offer', 'New Fashion Summer Sale', 'starting at $', '/assets/images/banner-3.jpg', 29.99, 'Shop Now', '/', '2024-07-10 00:54:06.964031', '2024-07-10 00:54:46.986899', true);


--
-- Data for Name: brands; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: cart_reminders; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: cartitems; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.cartitems (cartitemid, userid, productid, quantity, sizeid, colorid, createdat, updatedat) VALUES (23701904, 666574596, 35000034, 2, 10000035, 10000021, '2024-07-16 01:07:48.066402', '2024-07-16 16:54:16.055224');


--
-- Data for Name: categories; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (396120533, 'Shirts', '9149319', 'FASHION');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (966726005, 'Shorts & Jeans', '5146747', 'FASHION');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (911347783, 'Jacket', '1013006', 'FASHION');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (725423327, 'Dress & Frock', '7445707', 'FASHION');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (202560683, 'Innerwear', '5065298', 'FASHION');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (750590918, 'Hosiery', '8783089', 'FASHION');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (397918237, 'Sport', '5989576', 'FOOTWEAR');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (359556955, 'Formal', '15645563', 'FOOTWEAR');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (204267683, 'Boots', '48377550', 'FOOTWEAR');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (251327560, 'Casual', '47919233', 'FOOTWEAR');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (643579967, 'Cowboy Shoes', '20719437', 'FOOTWEAR');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (642778541, 'Safety Shoes', '40626762', 'FOOTWEAR');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (430565804, 'Party Wear Shoes', '50670239', 'FOOTWEAR');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (249520556, 'Branded', '31275451', 'FOOTWEAR');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (701908564, 'Firstcopy', '18798262', 'FOOTWEAR');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (890668749, 'Long Shoes', '19800048', 'FOOTWEAR');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (704588137, 'Necklace', '91542032', 'JEWELLERY');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (651311796, 'Earrings', '3558668', 'JEWELLERY');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (136330920, 'Couple Rings', '77241548', 'JEWELLERY');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (124631722, 'Pendants', '28022927', 'JEWELLERY');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (437537458, 'Crystal', '2433843', 'JEWELLERY');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (914913022, 'Bangles', '53975817', 'JEWELLERY');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (942241807, 'Bracelets', '12910041', 'JEWELLERY');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (225360974, 'Nosepin', '95978421', 'JEWELLERY');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (886321955, 'Chain', '19605058', 'JEWELLERY');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (133633789, 'Shampoo', '57724448', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (647581779, 'Bodywash', '38525410', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (287894345, 'Facewash', '53983914', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (604915562, 'Makeup Kit', '3367741', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (170032536, 'Liner', '8342637', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (949689297, 'Lipstick', '49431849', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (249255664, 'Perfume', '57656248', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (49743134, 'Body Soap', '89883094', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (279512860, 'Scrub', '48291440', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (561330193, 'Hair Gel', '63297659', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (802093982, 'Hair Colors', '3513816', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (183994337, 'Hair Dye', '54693788', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (989205241, 'Sunscreen', '67077735', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (217256273, 'Skin Lotion', '86801801', 'COSMETICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (319456917, 'Desktop', '38688941', 'ELECTRONICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (237505672, 'Laptop', '17946767', 'ELECTRONICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (84962408, 'Camera', '34961444', 'ELECTRONICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (823874113, 'Tablet', '71363607', 'ELECTRONICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (289031849, 'Headphone', '46649940', 'ELECTRONICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (953684141, 'Smart Watch', '56303032', 'ELECTRONICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (417528785, 'Smart TV', '77219061', 'ELECTRONICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (103787219, 'Keyboard', '13530993', 'ELECTRONICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (651586995, 'Mouse', '9763889', 'ELECTRONICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (540135577, 'Microphone', '24247866', 'ELECTRONICS');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (581619279, 'Clothes Perfume', '26194481', 'PERFUME');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (28885920, 'Deodorant', '50358792', 'PERFUME');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (140958697, 'Flower Fragrance', '7626347', 'PERFUME');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (490127086, 'Air Freshener', '80208421', 'PERFUME');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (741474101, 'Formal', '4061583', 'WOMEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (228396634, 'Casual', '58972715', 'WOMEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (695797566, 'Perfume', '13566745', 'WOMEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (15072800, 'Cosmetics', '44681500', 'WOMEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (659879521, 'Bags', '9998383', 'WOMEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (779437084, 'Earrings', '16555588', 'WOMEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (278725462, 'Necklace', '49633548', 'WOMEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (188464849, 'Makeup Kit', '10080253', 'WOMEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (294844724, 'Formal', '91427207', 'MEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (583086156, 'Casual', '80242466', 'MEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (200629899, 'Sports', '26837036', 'MEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (475582934, 'Jacket', '35990578', 'MEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (507914870, 'Sunglasses', '3026581', 'MEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (723618655, 'Shirt', '43601809', 'MEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (930057630, 'Wallet', '28645898', 'MEN');
INSERT INTO public.categories (categoryid, name, slug, maincategory) VALUES (912740617, 'TShirt', '5289385', 'FASHION');


--
-- Data for Name: checkout_sessions; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: collection_products; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: collections; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: contact_queries; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: conversation_messages; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: conversations; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: coupons; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.coupons (couponid, code, description, discountpercentage, maxdiscountamount, minpurchaseamount, validfrom, validuntil, createdat, updatedat, active, is_public, free_shipping, usage_limit, used_count, seller_id) VALUES (1, 'SUMMER2024', 'Summer Sale 2024', 15.00, 50.00, 100.00, '2024-06-21 00:00:00', '2024-09-21 00:00:00', '2024-06-21 13:45:05.864108', '2024-06-21 13:45:05.864108', true, false, false, NULL, 0, NULL);
INSERT INTO public.coupons (couponid, code, description, discountpercentage, maxdiscountamount, minpurchaseamount, validfrom, validuntil, createdat, updatedat, active, is_public, free_shipping, usage_limit, used_count, seller_id) VALUES (2, 'WINTER2024', 'Winter Wonderland Sale 2024', 20.00, 75.00, 150.00, '2024-11-01 00:00:00', '2025-02-28 00:00:00', '2024-06-21 13:46:37.489218', '2024-06-21 13:46:37.489218', true, false, false, NULL, 0, NULL);
INSERT INTO public.coupons (couponid, code, description, discountpercentage, maxdiscountamount, minpurchaseamount, validfrom, validuntil, createdat, updatedat, active, is_public, free_shipping, usage_limit, used_count, seller_id) VALUES (3, 'SPRING2025', 'Spring Fling Sale 2025', 10.00, 30.00, 80.00, '2025-03-01 00:00:00', '2025-05-31 00:00:00', '2024-06-21 13:46:37.489218', '2024-06-21 13:46:37.489218', true, false, false, NULL, 0, NULL);
INSERT INTO public.coupons (couponid, code, description, discountpercentage, maxdiscountamount, minpurchaseamount, validfrom, validuntil, createdat, updatedat, active, is_public, free_shipping, usage_limit, used_count, seller_id) VALUES (4, 'BLACKFRIDAY2024', 'Black Friday Sale 2024', 50.00, 100.00, 200.00, '2024-11-29 00:00:00', '2024-11-30 00:00:00', '2024-06-21 13:46:37.489218', '2024-06-21 13:46:37.489218', true, false, false, NULL, 0, NULL);
INSERT INTO public.coupons (couponid, code, description, discountpercentage, maxdiscountamount, minpurchaseamount, validfrom, validuntil, createdat, updatedat, active, is_public, free_shipping, usage_limit, used_count, seller_id) VALUES (5, 'CYBERMONDAY2024', 'Cyber Monday Sale 2024', 30.00, 60.00, 120.00, '2024-12-02 00:00:00', '2024-12-03 00:00:00', '2024-06-21 13:46:37.489218', '2024-06-21 13:46:37.489218', true, false, false, NULL, 0, NULL);
INSERT INTO public.coupons (couponid, code, description, discountpercentage, maxdiscountamount, minpurchaseamount, validfrom, validuntil, createdat, updatedat, active, is_public, free_shipping, usage_limit, used_count, seller_id) VALUES (6, 'NEWYEAR2025', 'New Year Sale 2025', 25.00, 50.00, 100.00, '2025-01-01 00:00:00', '2025-01-15 00:00:00', '2024-06-21 13:46:37.489218', '2024-06-21 13:46:37.489218', true, false, false, NULL, 0, NULL);


--
-- Data for Name: currencies; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('USD', 'US dollar', 1.00000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('EUR', 'Euro', 0.92000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('GBP', 'British pound', 0.79000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('CAD', 'Canadian dollar', 1.36000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('AUD', 'Australian dollar', 1.52000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('NZD', 'New Zealand dollar', 1.65000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('JPY', 'Japanese yen', 150.00000000, 0, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('INR', 'Indian rupee', 83.00000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('CHF', 'Swiss franc', 0.88000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('SEK', 'Swedish krona', 10.50000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('NOK', 'Norwegian krone', 10.70000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('DKK', 'Danish krone', 6.90000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('SGD', 'Singapore dollar', 1.34000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('HKD', 'Hong Kong dollar', 7.80000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('MXN', 'Mexican peso', 17.00000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('BRL', 'Brazilian real', 5.00000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('ZAR', 'South African rand', 18.50000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('AED', 'UAE dirham', 3.67000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');
INSERT INTO public.currencies (code, name, rate, decimals, enabled, updated_at, source) VALUES ('PLN', 'Polish zloty', 4.00000000, 2, false, '2026-11-09 06:55:39.047193+00', 'manual');


--
-- Data for Name: deals; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.deals (dealid, productid, end_time, sold, available) VALUES (1, 20000023, '2025-08-12 14:30:00', 15, 40);
INSERT INTO public.deals (dealid, productid, end_time, sold, available) VALUES (2, 20000024, '2025-08-25 09:45:00', 20, 40);


--
-- Data for Name: email_log; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: giftcards; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.giftcards (cardid, cardname, cardcode, description, balance, currency, expirydate, recipientname, recipientemail, sendername, senderemail, message, createdat, updatedat, status) VALUES (1, 'Birthday Gift', 'BDAY2024', 'Happy Birthday! Enjoy your special day with this gift card.', 100.00, 'USD', '2024-12-31', 'Alice Johnson', 'demo@demo.com', 'Bob Smith', 'bob.smith@example.com', 'Wishing you a fantastic birthday!', '2024-06-21 21:37:03.351668', '2024-06-21 21:37:03.351668', 'Active');
INSERT INTO public.giftcards (cardid, cardname, cardcode, description, balance, currency, expirydate, recipientname, recipientemail, sendername, senderemail, message, createdat, updatedat, status) VALUES (2, 'Anniversary Gift', 'ANNIV2024', 'Happy Anniversary! Celebrate your love with this gift card.', 150.00, 'USD', '2024-11-30', 'John Doe', 'demo@demo.com', 'Jane Doe', 'jane.doe@example.com', 'Happy Anniversary! Love, Jane.', '2024-06-21 21:37:03.351668', '2024-06-21 21:37:03.351668', 'Active');
INSERT INTO public.giftcards (cardid, cardname, cardcode, description, balance, currency, expirydate, recipientname, recipientemail, sendername, senderemail, message, createdat, updatedat, status) VALUES (3, 'Thank You Gift', 'THANKS2024', 'Thank you for your kindness and support. Enjoy this gift card.', 50.00, 'USD', '2024-10-31', 'Sam Wilson', 'demo@demo.com', 'Emily Clark', 'emily.clark@example.com', 'Thanks a lot, Sam. Best regards, Emily.', '2024-06-21 21:37:03.351668', '2024-06-21 21:37:03.351668', 'Active');
INSERT INTO public.giftcards (cardid, cardname, cardcode, description, balance, currency, expirydate, recipientname, recipientemail, sendername, senderemail, message, createdat, updatedat, status) VALUES (4, 'Holiday Gift', 'HOLIDAY2024', 'Season Greetings! Warm wishes and happy holidays.', 200.00, 'USD', '2024-12-25', 'Emma Brown', 'demo@demo.com', 'Lucas Green', 'lucas.green@example.com', 'Happy Holidays! Enjoy your gift. Best, Lucas.', '2024-06-21 21:37:03.351668', '2024-06-21 21:37:03.351668', 'Active');
INSERT INTO public.giftcards (cardid, cardname, cardcode, description, balance, currency, expirydate, recipientname, recipientemail, sendername, senderemail, message, createdat, updatedat, status) VALUES (5, 'Graduation Gift', 'GRAD2024', 'Congratulations on your graduation! Celebrate with this gift card.', 75.00, 'USD', '2024-09-30', 'Chris Lee', 'demo@demo.com', 'Pat Taylor', 'pat.taylor@example.com', 'Congrats on your achievement, Chris!', '2024-06-21 21:37:03.351668', '2024-06-21 21:37:03.351668', 'Active');


--
-- Data for Name: newsletter_subscribers; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: order_status_history; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: orderitems; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.orderitems (orderitemid, orderid, productid, quantity, shippingid, paymentid, colorid, sizeid, unit_price, seller_id, commission_percent, seller_earning, fulfilment_status, tracking_number, carrier, shipped_at, delivered_at, cancel_reason) VALUES (95758094, 16176577, 20000020, 1, 42228873, 86243815, 20000020, 20000020, NULL, NULL, NULL, 0.00, 'Pending', NULL, NULL, NULL, NULL, NULL);


--
-- Data for Name: orders; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.orders (orderid, userid, totalamount, orderstatus, createdat, updatedat, order_code, subtotal, discount_amount, tax_amount, coupon_code, cancelled_at, delivered_at, contact_email, gift_card_id, gift_card_amount, gift_restored) VALUES (16176577, 666574596, 30.00, 'Confirmed', '2024-07-17 16:48:18.792033', '2024-07-17 16:48:18.792033', 'IN', NULL, 0.00, 0.00, NULL, NULL, NULL, NULL, NULL, 0.00, false);


--
-- Data for Name: payments; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.payments (paymentid, orderid, paymentmethod, paymentstatus, amount, transactionid, createdat, updatedat, billingaddress, paymentgateway_id, refunded_amount, item_refunded, currency, fx_rate, charge_minor, refunded_charge_minor) VALUES (86243815, 16176577, 'Card', 'Confirmed', 10.00, 'TS-52566197-86243815-16176577', '2024-07-17 16:48:18.810615', '2024-07-17 16:48:18.810615', 49256814, 'pi_3PdVs6D7p9TT9EWx0h8Bnud2', 0.00, 0.00, NULL, NULL, NULL, 0);


--
-- Data for Name: product_variants; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: productcolors; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000001, 34000034, 'Brown', 'bg-brown-500', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000002, 34000034, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000003, 34100034, 'White', 'bg-white', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000004, 34100034, 'Blue', 'bg-blue-500', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000005, 34200034, 'Gray', 'bg-gray-500', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000006, 34200034, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000007, 34300034, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000008, 34300034, 'Floral', 'bg-floral', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000009, 34400034, 'Brown', 'bg-brown-500', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000010, 34400034, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000011, 34500034, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000012, 34500034, 'Brown', 'bg-brown-500', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000013, 34600034, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000014, 34600034, 'Silver', 'bg-silver-500', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000015, 34700034, 'Red', 'bg-red-500', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000016, 34700034, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000017, 34800034, 'Brown', 'bg-brown-500', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000018, 34800034, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000019, 34900034, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000020, 34900034, 'Gray', 'bg-gray-500', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000021, 35000034, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000022, 35000034, 'Brown', 'bg-brown-500', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000023, 35100034, 'White', 'bg-white', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000024, 35100034, 'Gray', 'bg-gray-200', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (10000025, 35100034, 'Black', 'bg-gray-900', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000001, 20000001, 'Red', 'bg-red-400', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000002, 20000002, 'Pink', 'bg-pink-400', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000003, 20000003, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000004, 20000004, 'White', 'bg-white', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000005, 20000005, 'Blue', 'bg-blue-400', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000006, 20000006, 'Brown', 'bg-yellow-700', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000007, 20000007, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000008, 20000008, 'Grey', 'bg-gray-400', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000009, 20000009, 'White', 'bg-white', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000010, 20000010, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000011, 20000011, 'Gold', 'bg-yellow-500', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000012, 20000012, 'White', 'bg-white', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000013, 20000013, 'White', 'bg-white', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000014, 20000014, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000015, 20000015, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000016, 20000016, 'Brown', 'bg-yellow-700', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000017, 20000017, 'Brown', 'bg-yellow-700', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000018, 20000018, 'Silver', 'bg-gray-300', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000019, 20000019, 'Red', 'bg-red-400', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000020, 20000020, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000021, 20000021, 'Platinum', 'bg-gray-200', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000022, 20000022, 'Black', 'bg-black', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000023, 20000023, 'White', 'bg-white', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (20000024, 20000024, 'Rose Gold', 'bg-pink-300', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (30000025, 30000025, 'Blue', 'bg-blue-400', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (30000026, 30000026, 'Gray', 'bg-gray-400', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (30000027, 30000027, 'Pink', 'bg-pink-400', NULL);
INSERT INTO public.productcolors (colorid, productid, colorname, colorclass, stock) VALUES (30000028, 30000028, 'Brown', 'bg-yellow-700', NULL);


--
-- Data for Name: productimages; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (1, 34000034, '/assets/images/products/jacket-4.jpg', 'Mens Winter Leathers Jacket', '2024-07-05 17:29:49.259673', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2, 34100034, '/assets/images/products/shirt-2.jpg', 'Pure Garment Dyed Cotton Shirt', '2024-07-05 17:29:49.259673', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (3, 34200034, '/assets/images/products/jacket-6.jpg', 'MEN Yarn Fleece Full-Zip Jacket', '2024-07-05 17:29:49.259673', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (4, 34300034, '/assets/images/products/clothes-4.jpg', 'Black Floral Wrap Midi Skirt', '2024-07-05 17:29:49.259673', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (5, 34400034, '/assets/images/products/shoe-2_1.jpg', 'Casual Men''s Brown Shoes', '2024-07-05 17:29:49.259673', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (6, 34500034, '/assets/images/products/watch-4.jpg', 'Pocket Watch Leather Pouch', '2024-07-05 17:29:49.259673', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (7, 34600034, '/assets/images/products/watch-2.jpg', 'Smart Watch Vital Plus', '2024-07-05 17:29:49.259673', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (8, 34700034, '/assets/images/products/party-wear-2.jpg', 'Womens Party Wear Shoes', '2024-07-05 17:29:49.259673', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (9, 34800034, '/assets/images/products/jacket-2.jpg', 'Mens Winter Leathers Jackets', '2024-07-05 17:29:49.259673', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (10, 34900034, '/assets/images/products/sports-4.jpg', 'Trekking & Running Shoes - Black', '2024-07-05 17:29:49.259673', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (11, 35000034, '/assets/images/products/shoe-1_1.jpg', 'Men''s Leather Formal Wear Shoes', '2024-07-05 17:29:49.259673', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (12, 35100034, '/assets/images/products/shorts-2.jpg', 'Better Basics French Terry Sweatshorts', '2024-07-05 17:29:49.259673', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000001, 20000001, '/assets/images/products/clothes-1.jpg', 'Relaxed Short Full Sleeves', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000002, 20000002, '/assets/images/products/clothes-2.jpg', 'Girls Pink Embro Design Top', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000003, 20000003, '/assets/images/products/clothes-3.jpg', 'Black Floral Wrap Midi Skirt', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000004, 20000004, '/assets/images/products/shirt-1.jpg', 'Pure Garment Dyed Cotton Shirt', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000005, 20000005, '/assets/images/products/jacket-5.jpg', 'MEN Yarn Fleece Full-Zip Jacket', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000006, 20000006, '/assets/images/products/jacket-1.jpg', 'Mens Winter Leathers Jackets', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000007, 20000007, '/assets/images/products/jacket-3.jpg', 'Mens Winter Leathers Jackets', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000008, 20000008, '/assets/images/products/shorts-1.jpg', 'Better Basics French Terry Sweatshorts', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000009, 20000009, '/assets/images/products/sports-1.jpg', 'Running & Trekking Shoes - White', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000010, 20000010, '/assets/images/products/sports-2.jpg', 'Trekking & Running Shoes - Black', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000011, 20000011, '/assets/images/products/party-wear-1.jpg', 'Womens Party Wear Shoes', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000012, 20000012, '/assets/images/products/sports-3.jpg', 'Sports Claw Women Shoes', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000013, 20000013, '/assets/images/products/sports-6.jpg', 'Air Trekking Shoes - White', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000014, 20000014, '/assets/images/products/shoe-3.jpg', 'Boot With Suede Detail', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000015, 20000015, '/assets/images/products/shoe-1.jpg', 'Men Leather Formal Wear Shoes', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000016, 20000016, '/assets/images/products/shoe-2.jpg', 'Casual Men Brown Shoes', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000017, 20000017, '/assets/images/products/watch-3.jpg', 'Pocket Watch Leather Pouch', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000018, 20000018, '/assets/images/products/jewellery-3.jpg', 'Silver Deer Heart Necklace', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000019, 20000019, '/assets/images/products/perfume.jpg', 'Titan 100 Ml Womens Perfume', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000020, 20000020, '/assets/images/products/belt.jpg', 'Men Leather Reversible Belt', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000021, 20000021, '/assets/images/products/jewellery-2.jpg', 'Platinum Zircon Classic Ring', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000022, 20000022, '/assets/images/products/watch-1.jpg', 'Smart Watche Vital Plus', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000023, 20000023, '/assets/images/products/shampoo.jpg', 'Shampoo Conditioner Packs', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (2000024, 20000024, '/assets/images/products/jewellery-1.jpg', 'Rose Gold Peacock Earrings', '2024-07-05 18:25:51.266022', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (30000025, 30000025, '/assets/images/products/1.jpg', 'Baby Fabric Shoes', '2024-07-05 18:34:24.88477', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (30000026, 30000026, '/assets/images/products/2.jpg', 'Men Hoodies T-Shirt', '2024-07-05 18:34:24.88477', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (30000027, 30000027, '/assets/images/products/3.jpg', 'Girls T-Shirt', '2024-07-05 18:34:24.88477', true);
INSERT INTO public.productimages (imageid, productid, imglink, imgalt, createdat, isprimary) VALUES (30000028, 30000028, '/assets/images/products/4.jpg', 'Woolen Hat For Men', '2024-07-05 18:34:24.88477', true);


--
-- Data for Name: productparams; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (34500034, true, false, false, 0, 2, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000012, false, false, true, 0, 2, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (35100034, true, false, false, 0, 1, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (30000026, false, true, true, 0, 7, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (34900034, true, false, false, 0, 1, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000009, false, false, true, 0, 3, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (34200034, false, false, false, 0, 1, 2, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (35000034, false, false, false, 0, 17, 5, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000020, false, true, false, 4.5, 33, 6, 2);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (34600034, false, false, false, 0, 14, 2, 1);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (30000028, false, true, true, 0, 8, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000001, true, false, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000002, false, true, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000003, false, false, true, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000004, true, false, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000005, false, true, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000006, false, false, true, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000007, true, false, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000008, false, true, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000010, true, false, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000011, false, true, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000013, true, false, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000014, false, true, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000015, false, false, true, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000016, true, false, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000017, false, true, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000018, false, false, true, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000021, false, false, true, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000022, true, false, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (34000034, false, false, true, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (34100034, true, false, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (34300034, false, true, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (34400034, false, false, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000023, false, true, false, 0, 4, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (34700034, true, false, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (34800034, false, false, false, 0, 0, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (30000025, false, true, true, 0, 14, 12, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000024, false, false, true, 0, 8, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (20000019, true, false, false, 0, 3, 0, 0);
INSERT INTO public.productparams (productid, issale, isnew, isdiscount, stars, views, sold, rating) VALUES (30000027, false, true, true, 0, 2, 0, 0);


--
-- Data for Name: products; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (34000034, 'Mens Winter Leathers Jackets', 'High-quality winter leather jacket for men, perfect for cold weather.', 475582934, 75.00, 48.00, 100, 'jacket, winter, leather, men', '2024-07-05 17:29:49.259673', '2024-07-05 17:29:49.259673', '1', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (34100034, 'Pure Garment Dyed Cotton Shirt', 'Pure garment dyed cotton shirt, comfortable and stylish.', 723618655, 56.00, 45.00, 100, 'shirt, cotton, men', '2024-07-05 17:29:49.259673', '2024-07-05 17:29:49.259673', '2', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (34200034, 'MEN Yarn Fleece Full-Zip Jacket', 'Men yarn fleece full-zip jacket, warm and cozy.', 475582934, 65.00, 58.00, 100, 'jacket, fleece, men', '2024-07-05 17:29:49.259673', '2024-07-05 17:29:49.259673', '3', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (34300034, 'Black Floral Wrap Midi Skirt', 'Black floral wrap midi skirt, elegant and fashionable.', 228396634, 35.00, 25.00, 100, 'skirt, floral, women', '2024-07-05 17:29:49.259673', '2024-07-05 17:29:49.259673', '4', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (34400034, 'Casual Men''s Brown Shoes', 'Casual men''s brown shoes, comfortable and stylish.', 583086156, 105.00, 99.00, 100, 'shoes, casual, men', '2024-07-05 17:29:49.259673', '2024-07-05 17:29:49.259673', '5', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (34500034, 'Pocket Watch Leather Pouch', 'Pocket watch leather pouch, stylish and durable.', 953684141, 170.00, 150.00, 100, 'watch, leather, pouch', '2024-07-05 17:29:49.259673', '2024-07-05 17:29:49.259673', '6', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (34600034, 'Smart Watch Vital Plus', 'Smart watch vital plus, advanced features and stylish design.', 953684141, 120.00, 100.00, 100, 'watch, smart, men', '2024-07-05 17:29:49.259673', '2024-07-05 17:29:49.259673', '7', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (34700034, 'Womens Party Wear Shoes', 'Women''s party wear shoes, stylish and comfortable.', 430565804, 30.00, 25.00, 100, 'shoes, party, women', '2024-07-05 17:29:49.259673', '2024-07-05 17:29:49.259673', '8', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (34800034, 'Mens Winter Leathers Jackets', 'High-quality winter leather jacket for men, perfect for cold weather.', 475582934, 45.00, 32.00, 100, 'jacket, winter, leather, men', '2024-07-05 17:29:49.259673', '2024-07-05 17:29:49.259673', '9', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (34900034, 'Trekking & Running Shoes - Black', 'Trekking & running shoes, perfect for outdoor activities.', 397918237, 64.00, 58.00, 100, 'shoes, trekking, running', '2024-07-05 17:29:49.259673', '2024-07-05 17:29:49.259673', '10', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (35000034, 'Men''s Leather Formal Wear Shoes', 'Men''s leather formal wear shoes, elegant and comfortable.', 294844724, 65.00, 50.00, 100, 'shoes, formal, men', '2024-07-05 17:29:49.259673', '2024-07-05 17:29:49.259673', '11', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (35100034, 'Better Basics French Terry Sweatshorts', 'Better basics french terry sweatshorts, comfortable and stylish.', 966726005, 85.00, 78.00, 100, 'shorts, sweatshorts, men', '2024-07-05 17:29:49.259673', '2024-07-05 17:29:49.259673', '12', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000001, 'Relaxed Short Full Sleeves', 'Comfortable and relaxed short full sleeves for casual wear', 396120533, 45.00, 12.00, 100, 'casual,summer,short', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000001', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000002, 'Girls Pink Embro Design Top', 'Stylish pink embroidered design top for girls', 228396634, 61.00, 9.00, 100, 'stylish,pink,embroidered', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000002', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000003, 'Black Floral Wrap Midi Skirt', 'Elegant black floral wrap midi skirt', 228396634, 76.00, 25.00, 100, 'elegant,black,floral', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000003', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000004, 'Pure Garment Dyed Cotton Shirt', 'Pure garment dyed cotton shirt for everyday use', 723618655, 68.00, 31.00, 100, 'everyday,cotton,shirt', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000004', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000005, 'MEN Yarn Fleece Full-Zip Jacket', 'Comfortable yarn fleece full-zip jacket for men', 475582934, 61.00, 11.00, 100, 'comfortable,fleece,men', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000005', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000006, 'Mens Winter Leathers Jackets', 'Warm and stylish winter leather jackets for men', 475582934, 32.00, 20.00, 100, 'warm,stylish,winter', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000006', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000007, 'Mens Winter Leathers Jackets', 'Warm and stylish winter leather jackets for men', 475582934, 50.00, 25.00, 100, 'warm,stylish,winter', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000007', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000008, 'Better Basics French Terry Sweatshorts', 'Comfortable French Terry sweatshorts', 966726005, 20.00, 10.00, 100, 'comfortable,french,terry', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000008', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000009, 'Running & Trekking Shoes - White', 'Durable running and trekking shoes in white', 397918237, 49.00, 15.00, 100, 'durable,running,trekking', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000009', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000010, 'Trekking & Running Shoes - Black', 'Durable trekking and running shoes in black', 397918237, 78.00, 36.00, 100, 'durable,trekking,running', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000010', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000011, 'Womens Party Wear Shoes', 'Elegant party wear shoes for women', 430565804, 94.00, 42.00, 100, 'elegant,party,shoes', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000011', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000017, 'Pocket Watch Leather Pouch', 'Classic leather pouch for pocket watches', 953684141, 50.00, 34.00, 100, 'classic,leather,pouch', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000017', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000018, 'Silver Deer Heart Necklace', 'Elegant silver deer heart necklace', 704588137, 84.00, 30.00, 100, 'elegant,silver,deer', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000018', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000019, 'Titan 100 Ml Womens Perfume', 'Refreshing Titan 100 ml perfume for women', 695797566, 42.00, 10.00, 100, 'refreshing,titan,perfume', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000019', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000020, 'Men Leather Reversible Belt', 'Stylish reversible leather belt for men', 294844724, 24.00, 10.00, 100, 'stylish,leather,reversible', '2024-07-05 18:25:51.266022', '2024-07-05 18:25:51.266022', '2000020', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (30000025, 'Baby Fabric Shoes', 'Comfortable baby fabric shoes for all-day wear.', 251327560, 5.00, 4.00, 100, 'baby,shoes,fabric', '2024-07-05 18:34:24.88477', '2024-07-05 18:34:24.88477', '30000025', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (30000026, 'Men Hoodies T-Shirt', 'Stylish and comfortable hoodies t-shirt for men.', 912740617, 5.00, 4.00, 100, 'mens,hoodies,t-shirt', '2024-07-05 18:34:24.88477', '2024-07-05 18:34:24.88477', '30000026', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (30000027, 'Girls T-Shirt', 'Fashionable girls t-shirt with unique design.', 912740617, 5.00, 4.00, 100, 'girls,t-shirt,fashion', '2024-07-05 18:34:24.88477', '2024-07-05 18:34:24.88477', '30000027', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (30000028, 'Woolen Hat For Men', 'Warm woolen hat for men.', 583086156, 5.00, 4.00, 100, 'mens,hat,woolen', '2024-07-05 18:34:24.88477', '2024-07-05 18:34:24.88477', '30000028', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000012, 'Sports Claw Women Shoes', 'High-performance sports claw shoes for women', 397918237, 65.00, 54.00, 100, 'high-performance,sports,claw', '2024-07-05 18:25:51.266022', '2024-07-06 19:29:10.431015', '2000012', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000013, 'Air Trekking Shoes - White', 'Air trekking shoes in white for outdoor activities', 397918237, 55.00, 52.00, 100, 'air,trekking,white', '2024-07-05 18:25:51.266022', '2024-07-06 19:29:10.431015', '2000013', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000014, 'Boot With Suede Detail', 'Stylish boots with suede detail', 204267683, 30.00, 20.00, 100, 'stylish,boots,suede', '2024-07-05 18:25:51.266022', '2024-07-06 19:29:10.431015', '2000014', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000015, 'Men Leather Formal Wear Shoes', 'Elegant leather formal wear shoes for men', 359556955, 78.00, 56.00, 100, 'elegant,leather,formal', '2024-07-05 18:25:51.266022', '2024-07-06 19:29:10.431015', '2000015', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000016, 'Casual Men Brown Shoes', 'Casual brown shoes for men', 359556955, 55.00, 50.00, 100, 'casual,brown,men', '2024-07-05 18:25:51.266022', '2024-07-06 19:29:10.431015', '2000016', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000021, 'Platinum Zircon Classic Ring', 'Elegant platinum zircon classic ring', 136330920, 72.00, 62.00, 100, 'elegant,platinum,zircon', '2024-07-05 18:25:51.266022', '2024-07-06 19:29:10.431015', '2000021', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000022, 'Smart Watche Vital Plus', 'Advanced smart watch Vital Plus', 953684141, 78.00, 56.00, 100, 'advanced,smart,vital', '2024-07-05 18:25:51.266022', '2024-07-06 19:29:10.431015', '2000022', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000023, 'Shampoo Conditioner Packs', 'Refreshing shampoo and conditioner packs', 136330920, 30.00, 20.00, 100, 'refreshing,shampoo,conditioner', '2024-07-05 18:25:51.266022', '2024-07-06 19:29:10.431015', '2000023', 1, NULL, NULL, NULL, NULL, false, 'standard');
INSERT INTO public.products (productid, title, description, categoryid, price, discount, stock, tags, createdat, updatedat, imgid, seller_id, archived_at, archive_reason, brandid, return_window_days, final_sale, tax_class) VALUES (20000024, 'Rose Gold Peacock Earrings', 'Elegant rose gold peacock earrings', 651311796, 30.00, 20.00, 100, 'elegant,rose,peacock', '2024-07-05 18:25:51.266022', '2024-07-06 19:29:10.431015', '2000024', 1, NULL, NULL, NULL, NULL, false, 'standard');


--
-- Data for Name: productsizes; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000001, 34000034, 'S', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000002, 34000034, 'M', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000003, 34000034, 'L', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000004, 34000034, 'XL', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000005, 34100034, 'S', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000006, 34100034, 'M', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000007, 34100034, 'L', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000008, 34100034, 'XL', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000009, 34200034, 'S', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000010, 34200034, 'M', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000011, 34200034, 'L', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000012, 34200034, 'XL', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000013, 34300034, 'S', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000014, 34300034, 'M', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000015, 34300034, 'L', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000016, 34300034, 'XL', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000017, 34400034, '7', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000018, 34400034, '8', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000019, 34400034, '9', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000020, 34400034, '10', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000021, 34500034, 'One Size', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000022, 34600034, 'One Size', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000023, 34700034, '7', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000024, 34700034, '8', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000025, 34700034, '9', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000026, 34700034, '10', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000027, 34800034, 'S', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000028, 34800034, 'M', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000029, 34800034, 'L', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000030, 34800034, 'XL', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000031, 34900034, '7', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000032, 34900034, '8', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000033, 34900034, '9', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000034, 34900034, '10', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000035, 35000034, '7', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000036, 35000034, '8', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000037, 35000034, '9', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000038, 35000034, '10', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000039, 35100034, 'S', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000040, 35100034, 'M', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000041, 35100034, 'L', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (10000042, 35100034, 'XL', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000001, 20000001, 'S', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000002, 20000002, 'M', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000003, 20000003, 'L', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000004, 20000004, 'XL', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000005, 20000005, 'XXL', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000006, 20000006, 'M', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000007, 20000007, 'L', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000008, 20000008, 'XL', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000009, 20000009, '10', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000010, 20000010, '9', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000011, 20000011, '8', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000012, 20000012, '7', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000013, 20000013, '10', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000014, 20000014, '9', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000015, 20000015, '8', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000016, 20000016, '7', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000017, 20000017, 'Default', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000018, 20000018, 'Default', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000019, 20000019, 'Default', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000020, 20000020, 'Default', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000021, 20000021, '6', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000022, 20000022, '7', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000023, 20000023, 'Default', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (20000024, 20000024, 'Default', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (30000025, 30000025, 'S', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (30000026, 30000026, 'M', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (30000027, 30000027, 'L', true, NULL);
INSERT INTO public.productsizes (sizeid, productid, sizename, instock, stock) VALUES (30000028, 30000028, 'XL', true, NULL);


--
-- Data for Name: return_requests; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: return_seller_notes; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: reviews; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: savedpaymentcards; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: schema_migrations; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.schema_migrations (name, applied_at) VALUES ('001_orders_lifecycle_and_integrity.sql', '2026-11-07 23:39:48.33346');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('002_sync_sequences.sql', '2026-11-07 23:39:48.353966');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('003_security_and_operations.sql', '2026-11-07 23:39:48.358279');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('004_verification_privacy_archiving.sql', '2026-11-07 23:39:48.364119');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('005_guest_checkout.sql', '2026-11-07 23:39:48.36592');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('006_carriers.sql', '2026-11-07 23:39:48.366884');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('007_international_addresses_and_messages.sql', '2026-11-07 23:39:48.367674');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('008_gift_cards.sql', '2026-11-07 23:39:48.369486');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('009_unescape_emails.sql', '2026-11-07 23:39:48.371539');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('010_signup_unconfirmed.sql', '2026-11-07 23:39:48.372717');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('011_address_history.sql', '2026-11-08 04:00:45.074666');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('012_admin_controls.sql', '2026-11-08 04:00:45.139741');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('013_sellers_sequence.sql', '2026-11-08 04:00:45.214199');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('014_marketplace.sql', '2026-11-08 04:00:45.272757');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('015_marketplace_completion.sql', '2026-11-08 04:00:45.341354');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('016_admin_seller_crud.sql', '2026-11-08 04:07:11.127583');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('017_banner_active.sql', '2026-11-08 04:09:08.804726');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('018_variants_messaging_storefront.sql', '2026-11-09 03:49:22.428861');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('019_variant_stock.sql', '2026-11-09 04:23:15.696195');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('020_seller_terms.sql', '2026-11-09 06:01:27.015459');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('021_seller_shipping.sql', '2026-11-09 06:01:27.133306');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('022_wishlist_share.sql', '2026-11-09 06:01:27.248181');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('023_message_images.sql', '2026-11-09 06:01:27.354782');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('024_variant_price.sql', '2026-11-09 06:36:48.592676');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('025_seller_coupons.sql', '2026-11-09 06:36:48.748294');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('026_two_factor.sql', '2026-11-09 06:36:48.908401');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('027_saved_cards.sql', '2026-11-09 06:36:49.052817');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('028_currencies.sql', '2026-11-09 06:55:39.128878');
INSERT INTO public.schema_migrations (name, applied_at) VALUES ('029_catalog_returns_tax_search_newsletter.sql', '2026-11-11 02:51:20.243725');


--
-- Data for Name: search_log; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: seller_payouts; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: sellers; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.sellers (seller_id, name, email, password, phone_number, company_name, tax_id, registration_number, store_url, business_description, profile_image_url, join_date, rating, addressline1, addressline2, city, state, country, postalcode, userid, status, commission_percent, payout_details, applied_at, decided_at, decision_note, stripe_account_id, stripe_ready, banner_url, tagline, shipping_policy, return_policy, terms_accepted_at, shipping_rate, free_shipping_over) VALUES (1, 'John Doe', 'johndoe@example.com', 'password123', '1234567890', 'Doe Electronics', 'TX12345678', 'REG123456', 'http://doeelectronics.example.com', 'Leading supplier of electronic gadgets.', 'http://doeelectronics.example.com/profile.jpg', '2023-01-15', 4.50, '123 Main St', 'Suite 100', 'New York', 'NY', 'USA', '10001', NULL, 'approved', NULL, NULL, '2026-11-08 04:00:45.272757+00', NULL, NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.sellers (seller_id, name, email, password, phone_number, company_name, tax_id, registration_number, store_url, business_description, profile_image_url, join_date, rating, addressline1, addressline2, city, state, country, postalcode, userid, status, commission_percent, payout_details, applied_at, decided_at, decision_note, stripe_account_id, stripe_ready, banner_url, tagline, shipping_policy, return_policy, terms_accepted_at, shipping_rate, free_shipping_over) VALUES (2, 'Jane Smith', 'janesmith@example.com', 'password456', '0987654321', 'Smith Fashion', 'TX87654321', 'REG654321', 'http://smithfashion.example.com', 'High-quality fashion apparel and accessories.', 'http://smithfashion.example.com/profile.jpg', '2022-03-10', 4.80, '456 Market St', '', 'San Francisco', 'CA', 'USA', '94105', NULL, 'approved', NULL, NULL, '2026-11-08 04:00:45.272757+00', NULL, NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.sellers (seller_id, name, email, password, phone_number, company_name, tax_id, registration_number, store_url, business_description, profile_image_url, join_date, rating, addressline1, addressline2, city, state, country, postalcode, userid, status, commission_percent, payout_details, applied_at, decided_at, decision_note, stripe_account_id, stripe_ready, banner_url, tagline, shipping_policy, return_policy, terms_accepted_at, shipping_rate, free_shipping_over) VALUES (3, 'Alice Johnson', 'alicejohnson@example.com', 'password789', '5555555555', 'Johnson Home Goods', 'TX11223344', 'REG112233', 'http://johnsonhomegoods.example.com', 'Home goods and furniture.', 'http://johnsonhomegoods.example.com/profile.jpg', '2021-07-22', 4.30, '789 Broadway', 'Apt 5', 'Los Angeles', 'CA', 'USA', '90001', NULL, 'approved', NULL, NULL, '2026-11-08 04:00:45.272757+00', NULL, NULL, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL);


--
-- Data for Name: settings; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: shipping; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.shipping (shippingid, orderid, addressid, shippingmethod, shippingcost, trackingnumber, shippedat, deliveredat, createdat, updatedat, carrier) VALUES (42228873, 16176577, 49256814, 'Express', 5.00, 'IN16176577-86243815-TS-52566197-86243815-16176577', NULL, '2024-07-22 16:48:18', '2024-07-17 16:48:18.809074', '2024-07-17 16:48:18.809074', NULL);


--
-- Data for Name: shipping_rates; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: stripe_events; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: usercoupons; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.usercoupons (usercouponid, userid, couponid, usedat, createdat, updatedat) VALUES (1, 666574596, 1, '2024-07-01 00:00:00', '2024-06-21 13:45:05.864108', '2024-06-21 13:45:05.864108');
INSERT INTO public.usercoupons (usercouponid, userid, couponid, usedat, createdat, updatedat) VALUES (2, 666574596, 2, '2024-12-15 00:00:00', '2024-06-21 13:46:37.489218', '2024-06-21 13:46:37.489218');
INSERT INTO public.usercoupons (usercouponid, userid, couponid, usedat, createdat, updatedat) VALUES (3, 666574596, 3, '2025-03-10 00:00:00', '2024-06-21 13:46:37.489218', '2024-06-21 13:46:37.489218');
INSERT INTO public.usercoupons (usercouponid, userid, couponid, usedat, createdat, updatedat) VALUES (4, 666574596, 4, '2024-11-29 00:00:00', '2024-06-21 13:46:37.489218', '2024-06-21 13:46:37.489218');
INSERT INTO public.usercoupons (usercouponid, userid, couponid, usedat, createdat, updatedat) VALUES (5, 666574596, 5, '2024-12-02 00:00:00', '2024-06-21 13:46:37.489218', '2024-06-21 13:46:37.489218');
INSERT INTO public.usercoupons (usercouponid, userid, couponid, usedat, createdat, updatedat) VALUES (6, 666574596, 6, '2025-01-01 00:00:00', '2024-06-21 13:46:37.489218', '2024-06-21 13:46:37.489218');


--
-- Data for Name: users; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.users (userid, username, email, password, mobile_number, dob, creation_ip, role, createdat, updatedat, update_ip, otp, promotional, token_version, otp_attempts, email_verified_at, email_verify_hash, email_verify_expires, deleted_at, is_guest, guest_contact_email, signup_unconfirmed, disabled_at, totp_secret, totp_pending, totp_enabled_at, totp_last_step, totp_recovery, stripe_customer_id) VALUES (666574596, 'Demo Account', 'demo@demo.com', '$2b$10$fWjFMIahgNNVoTX3hzAplOKtQw3.rt3H1v1awmuSDGf1QPr30qrbu', '5345244353', '2024-07-16', '::1', 'customer', '2024-06-19 14:12:00.773511', '2026-11-07 23:39:48.364119', '::1', NULL, true, 0, 0, '2024-06-19 14:12:00.773511', NULL, NULL, NULL, false, NULL, false, NULL, NULL, NULL, NULL, NULL, NULL, NULL);


--
-- Data for Name: wishlist_shares; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: wishlistitems; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.wishlistitems (wishlistitemid, userid, productid, addedat) VALUES (18501881, 666574596, 30000026, '2024-07-10 20:14:58.572349');


--
-- Name: addresses_addressid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.addresses_addressid_seq', 49256814, true);


--
-- Name: admin_audit_log_auditid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.admin_audit_log_auditid_seq', 1, false);


--
-- Name: articles_article_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.articles_article_id_seq', 4, true);


--
-- Name: banners_bannerid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.banners_bannerid_seq', 3, true);


--
-- Name: brands_brandid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.brands_brandid_seq', 1, false);


--
-- Name: cartitems_cartitemid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.cartitems_cartitemid_seq', 23701904, true);


--
-- Name: categories_categoryid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.categories_categoryid_seq', 989205241, true);


--
-- Name: collections_collectionid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.collections_collectionid_seq', 1, false);


--
-- Name: contact_queries_queryid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.contact_queries_queryid_seq', 1, false);


--
-- Name: conversation_messages_messageid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.conversation_messages_messageid_seq', 1, false);


--
-- Name: conversations_conversationid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.conversations_conversationid_seq', 1, false);


--
-- Name: coupons_couponid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.coupons_couponid_seq', 6, true);


--
-- Name: deals_dealid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.deals_dealid_seq', 2, true);


--
-- Name: email_log_emailid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.email_log_emailid_seq', 1, false);


--
-- Name: giftcards_cardid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.giftcards_cardid_seq', 5, true);


--
-- Name: newsletter_subscribers_subscriberid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.newsletter_subscribers_subscriberid_seq', 1, false);


--
-- Name: order_status_history_historyid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.order_status_history_historyid_seq', 1, false);


--
-- Name: orderitems_orderitemid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.orderitems_orderitemid_seq', 95758094, true);


--
-- Name: orders_orderid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.orders_orderid_seq', 16176577, true);


--
-- Name: payments_paymentid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.payments_paymentid_seq', 86243815, true);


--
-- Name: product_variants_variantid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.product_variants_variantid_seq', 1, false);


--
-- Name: productcolors_colorid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.productcolors_colorid_seq', 30000028, true);


--
-- Name: productimages_imageid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.productimages_imageid_seq', 30000028, true);


--
-- Name: productparams_productid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.productparams_productid_seq', 35100034, true);


--
-- Name: products_productid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.products_productid_seq', 35100034, true);


--
-- Name: productsizes_sizeid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.productsizes_sizeid_seq', 30000028, true);


--
-- Name: return_requests_returnid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.return_requests_returnid_seq', 1, false);


--
-- Name: reviews_reviewid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.reviews_reviewid_seq', 1, false);


--
-- Name: savedpaymentcards_cardid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.savedpaymentcards_cardid_seq', 1, false);


--
-- Name: search_log_searchid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.search_log_searchid_seq', 1, false);


--
-- Name: seller_payouts_payoutid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.seller_payouts_payoutid_seq', 1, false);


--
-- Name: sellers_seller_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.sellers_seller_id_seq', 4, false);


--
-- Name: shipping_rates_rateid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.shipping_rates_rateid_seq', 1, false);


--
-- Name: shipping_shippingid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.shipping_shippingid_seq', 42228873, true);


--
-- Name: usercoupons_usercouponid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.usercoupons_usercouponid_seq', 6, true);


--
-- Name: users_userid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.users_userid_seq', 666574596, true);


--
-- Name: wishlistitems_wishlistitemid_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.wishlistitems_wishlistitemid_seq', 18501881, true);


--
-- Name: addresses addresses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.addresses
    ADD CONSTRAINT addresses_pkey PRIMARY KEY (addressid);


--
-- Name: admin_audit_log admin_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_audit_log
    ADD CONSTRAINT admin_audit_log_pkey PRIMARY KEY (auditid);


--
-- Name: articles articles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.articles
    ADD CONSTRAINT articles_pkey PRIMARY KEY (article_id);


--
-- Name: banners banners_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.banners
    ADD CONSTRAINT banners_pkey PRIMARY KEY (bannerid);


--
-- Name: brands brands_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.brands
    ADD CONSTRAINT brands_pkey PRIMARY KEY (brandid);


--
-- Name: cart_reminders cart_reminders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart_reminders
    ADD CONSTRAINT cart_reminders_pkey PRIMARY KEY (userid);


--
-- Name: cartitems cartitems_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cartitems
    ADD CONSTRAINT cartitems_pkey PRIMARY KEY (cartitemid);


--
-- Name: categories categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (categoryid);


--
-- Name: categories categories_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_slug_key UNIQUE (slug);


--
-- Name: checkout_sessions checkout_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_sessions
    ADD CONSTRAINT checkout_sessions_pkey PRIMARY KEY (intent_id);


--
-- Name: collection_products collection_products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_products
    ADD CONSTRAINT collection_products_pkey PRIMARY KEY (collectionid, productid);


--
-- Name: collections collections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collections
    ADD CONSTRAINT collections_pkey PRIMARY KEY (collectionid);


--
-- Name: contact_queries contact_queries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contact_queries
    ADD CONSTRAINT contact_queries_pkey PRIMARY KEY (queryid);


--
-- Name: conversation_messages conversation_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversation_messages
    ADD CONSTRAINT conversation_messages_pkey PRIMARY KEY (messageid);


--
-- Name: conversations conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_pkey PRIMARY KEY (conversationid);


--
-- Name: coupons coupons_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coupons
    ADD CONSTRAINT coupons_code_key UNIQUE (code);


--
-- Name: coupons coupons_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coupons
    ADD CONSTRAINT coupons_pkey PRIMARY KEY (couponid);


--
-- Name: currencies currencies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.currencies
    ADD CONSTRAINT currencies_pkey PRIMARY KEY (code);


--
-- Name: deals deals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deals
    ADD CONSTRAINT deals_pkey PRIMARY KEY (dealid);


--
-- Name: email_log email_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_log
    ADD CONSTRAINT email_log_pkey PRIMARY KEY (emailid);


--
-- Name: giftcards giftcards_cardcode_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.giftcards
    ADD CONSTRAINT giftcards_cardcode_key UNIQUE (cardcode);


--
-- Name: giftcards giftcards_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.giftcards
    ADD CONSTRAINT giftcards_pkey PRIMARY KEY (cardid);


--
-- Name: newsletter_subscribers newsletter_subscribers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.newsletter_subscribers
    ADD CONSTRAINT newsletter_subscribers_pkey PRIMARY KEY (subscriberid);


--
-- Name: order_status_history order_status_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_status_history
    ADD CONSTRAINT order_status_history_pkey PRIMARY KEY (historyid);


--
-- Name: orderitems orderitems_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orderitems
    ADD CONSTRAINT orderitems_pkey PRIMARY KEY (orderitemid);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (orderid);


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (paymentid);


--
-- Name: product_variants product_variants_colorid_sizeid_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_colorid_sizeid_key UNIQUE (colorid, sizeid);


--
-- Name: product_variants product_variants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_pkey PRIMARY KEY (variantid);


--
-- Name: productcolors productcolors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.productcolors
    ADD CONSTRAINT productcolors_pkey PRIMARY KEY (colorid);


--
-- Name: productimages productimages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.productimages
    ADD CONSTRAINT productimages_pkey PRIMARY KEY (imageid);


--
-- Name: productparams productparams_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.productparams
    ADD CONSTRAINT productparams_pkey PRIMARY KEY (productid);


--
-- Name: products products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (productid);


--
-- Name: productsizes productsizes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.productsizes
    ADD CONSTRAINT productsizes_pkey PRIMARY KEY (sizeid);


--
-- Name: return_requests return_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.return_requests
    ADD CONSTRAINT return_requests_pkey PRIMARY KEY (returnid);


--
-- Name: return_seller_notes return_seller_notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.return_seller_notes
    ADD CONSTRAINT return_seller_notes_pkey PRIMARY KEY (returnid, seller_id);


--
-- Name: reviews reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_pkey PRIMARY KEY (reviewid);


--
-- Name: savedpaymentcards savedpaymentcards_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.savedpaymentcards
    ADD CONSTRAINT savedpaymentcards_pkey PRIMARY KEY (cardid);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (name);


--
-- Name: search_log search_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.search_log
    ADD CONSTRAINT search_log_pkey PRIMARY KEY (searchid);


--
-- Name: seller_payouts seller_payouts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_payouts
    ADD CONSTRAINT seller_payouts_pkey PRIMARY KEY (payoutid);


--
-- Name: sellers sellers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sellers
    ADD CONSTRAINT sellers_pkey PRIMARY KEY (seller_id);


--
-- Name: settings settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settings
    ADD CONSTRAINT settings_pkey PRIMARY KEY (key);


--
-- Name: shipping shipping_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipping
    ADD CONSTRAINT shipping_pkey PRIMARY KEY (shippingid);


--
-- Name: shipping_rates shipping_rates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipping_rates
    ADD CONSTRAINT shipping_rates_pkey PRIMARY KEY (rateid);


--
-- Name: stripe_events stripe_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stripe_events
    ADD CONSTRAINT stripe_events_pkey PRIMARY KEY (event_id);


--
-- Name: usercoupons usercoupons_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usercoupons
    ADD CONSTRAINT usercoupons_pkey PRIMARY KEY (usercouponid);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_mobile_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_mobile_number_key UNIQUE (mobile_number);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (userid);


--
-- Name: wishlist_shares wishlist_shares_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wishlist_shares
    ADD CONSTRAINT wishlist_shares_pkey PRIMARY KEY (userid);


--
-- Name: wishlist_shares wishlist_shares_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wishlist_shares
    ADD CONSTRAINT wishlist_shares_token_key UNIQUE (token);


--
-- Name: wishlistitems wishlistitems_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wishlistitems
    ADD CONSTRAINT wishlistitems_pkey PRIMARY KEY (wishlistitemid);


--
-- Name: admin_audit_log_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX admin_audit_log_created_idx ON public.admin_audit_log USING btree (createdat DESC);


--
-- Name: brands_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX brands_name_key ON public.brands USING btree (lower((name)::text));


--
-- Name: brands_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX brands_slug_key ON public.brands USING btree (lower((slug)::text));


--
-- Name: checkout_sessions_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkout_sessions_created_idx ON public.checkout_sessions USING btree (createdat);


--
-- Name: collection_products_product_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX collection_products_product_idx ON public.collection_products USING btree (productid);


--
-- Name: collections_slug_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX collections_slug_key ON public.collections USING btree (lower((slug)::text));


--
-- Name: conversation_messages_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX conversation_messages_idx ON public.conversation_messages USING btree (conversationid, messageid);


--
-- Name: conversations_seller_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX conversations_seller_idx ON public.conversations USING btree (seller_id, last_message_at DESC);


--
-- Name: conversations_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX conversations_user_idx ON public.conversations USING btree (userid, last_message_at DESC);


--
-- Name: coupons_seller_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX coupons_seller_idx ON public.coupons USING btree (seller_id) WHERE (seller_id IS NOT NULL);


--
-- Name: email_log_retry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_log_retry_idx ON public.email_log USING btree (next_retry_at) WHERE (((status)::text = 'failed'::text) AND (payload IS NOT NULL));


--
-- Name: giftcards_code_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX giftcards_code_uniq ON public.giftcards USING btree (upper((cardcode)::text));


--
-- Name: newsletter_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX newsletter_email_key ON public.newsletter_subscribers USING btree (lower((email)::text));


--
-- Name: order_status_history_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX order_status_history_order_idx ON public.order_status_history USING btree (orderid);


--
-- Name: orderitems_orderid_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orderitems_orderid_idx ON public.orderitems USING btree (orderid);


--
-- Name: orderitems_seller_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orderitems_seller_idx ON public.orderitems USING btree (seller_id) WHERE (seller_id IS NOT NULL);


--
-- Name: orders_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orders_status_idx ON public.orders USING btree (orderstatus);


--
-- Name: orders_userid_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX orders_userid_idx ON public.orders USING btree (userid);


--
-- Name: payments_gateway_id_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX payments_gateway_id_uniq ON public.payments USING btree (paymentgateway_id) WHERE (paymentgateway_id IS NOT NULL);


--
-- Name: product_variants_product_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX product_variants_product_idx ON public.product_variants USING btree (productid);


--
-- Name: products_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX products_active_idx ON public.products USING btree (productid) WHERE (archived_at IS NULL);


--
-- Name: products_brand_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX products_brand_idx ON public.products USING btree (brandid);


--
-- Name: return_requests_open_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX return_requests_open_uniq ON public.return_requests USING btree (orderid) WHERE ((status)::text = ANY (ARRAY[('Requested'::character varying)::text, ('Approved'::character varying)::text, ('Received'::character varying)::text]));


--
-- Name: search_log_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX search_log_created_idx ON public.search_log USING btree (createdat);


--
-- Name: seller_payouts_seller_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX seller_payouts_seller_idx ON public.seller_payouts USING btree (seller_id);


--
-- Name: sellers_userid_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX sellers_userid_key ON public.sellers USING btree (userid) WHERE (userid IS NOT NULL);


--
-- Name: shipping_rates_country_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX shipping_rates_country_uniq ON public.shipping_rates USING btree (lower((country)::text));


--
-- Name: usercoupons_user_coupon_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX usercoupons_user_coupon_uniq ON public.usercoupons USING btree (userid, couponid);


--
-- Name: addresses update_address_updatedat_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_address_updatedat_trigger BEFORE UPDATE ON public.addresses FOR EACH ROW EXECUTE FUNCTION public.update_updatedat_column();


--
-- Name: cartitems update_cartitem_updatedat_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_cartitem_updatedat_trigger BEFORE UPDATE ON public.cartitems FOR EACH ROW EXECUTE FUNCTION public.update_updatedat_column();


--
-- Name: giftcards update_giftcard_updatedat_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_giftcard_updatedat_trigger BEFORE UPDATE ON public.giftcards FOR EACH ROW EXECUTE FUNCTION public.update_updatedat_column();


--
-- Name: orders update_order_updatedat_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_order_updatedat_trigger BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.update_updatedat_column();


--
-- Name: payments update_payment_updatedat_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_payment_updatedat_trigger BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.update_updatedat_column();


--
-- Name: products update_product_updatedat_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_product_updatedat_trigger BEFORE UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.update_updatedat_column();


--
-- Name: reviews update_review_updatedat_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_review_updatedat_trigger BEFORE UPDATE ON public.reviews FOR EACH ROW EXECUTE FUNCTION public.update_updatedat_column();


--
-- Name: shipping update_shipping_updatedat_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_shipping_updatedat_trigger BEFORE UPDATE ON public.shipping FOR EACH ROW EXECUTE FUNCTION public.update_updatedat_column();


--
-- Name: banners update_updatedat_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_updatedat_trigger BEFORE UPDATE ON public.banners FOR EACH ROW EXECUTE FUNCTION public.update_updatedat_column();


--
-- Name: users update_updatedat_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_updatedat_trigger BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.update_updatedat_column();


--
-- Name: addresses addresses_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.addresses
    ADD CONSTRAINT addresses_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid) ON DELETE CASCADE;


--
-- Name: admin_audit_log admin_audit_log_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.admin_audit_log
    ADD CONSTRAINT admin_audit_log_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES public.users(userid) ON DELETE SET NULL;


--
-- Name: cart_reminders cart_reminders_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cart_reminders
    ADD CONSTRAINT cart_reminders_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid) ON DELETE CASCADE;


--
-- Name: cartitems cartitems_productid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cartitems
    ADD CONSTRAINT cartitems_productid_fkey FOREIGN KEY (productid) REFERENCES public.products(productid) ON DELETE CASCADE;


--
-- Name: cartitems cartitems_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cartitems
    ADD CONSTRAINT cartitems_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid) ON DELETE CASCADE;


--
-- Name: checkout_sessions checkout_sessions_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_sessions
    ADD CONSTRAINT checkout_sessions_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid) ON DELETE CASCADE;


--
-- Name: collection_products collection_products_collectionid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_products
    ADD CONSTRAINT collection_products_collectionid_fkey FOREIGN KEY (collectionid) REFERENCES public.collections(collectionid) ON DELETE CASCADE;


--
-- Name: collection_products collection_products_productid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.collection_products
    ADD CONSTRAINT collection_products_productid_fkey FOREIGN KEY (productid) REFERENCES public.products(productid) ON DELETE CASCADE;


--
-- Name: conversation_messages conversation_messages_conversationid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversation_messages
    ADD CONSTRAINT conversation_messages_conversationid_fkey FOREIGN KEY (conversationid) REFERENCES public.conversations(conversationid) ON DELETE CASCADE;


--
-- Name: conversations conversations_orderid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_orderid_fkey FOREIGN KEY (orderid) REFERENCES public.orders(orderid) ON DELETE SET NULL;


--
-- Name: conversations conversations_productid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_productid_fkey FOREIGN KEY (productid) REFERENCES public.products(productid) ON DELETE SET NULL;


--
-- Name: conversations conversations_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.sellers(seller_id) ON DELETE CASCADE;


--
-- Name: conversations conversations_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid) ON DELETE CASCADE;


--
-- Name: coupons coupons_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.coupons
    ADD CONSTRAINT coupons_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.sellers(seller_id) ON DELETE CASCADE;


--
-- Name: order_status_history order_status_history_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_status_history
    ADD CONSTRAINT order_status_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.users(userid) ON DELETE SET NULL;


--
-- Name: order_status_history order_status_history_orderid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_status_history
    ADD CONSTRAINT order_status_history_orderid_fkey FOREIGN KEY (orderid) REFERENCES public.orders(orderid) ON DELETE CASCADE;


--
-- Name: orderitems orderitems_orderid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orderitems
    ADD CONSTRAINT orderitems_orderid_fkey FOREIGN KEY (orderid) REFERENCES public.orders(orderid);


--
-- Name: orderitems orderitems_productid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orderitems
    ADD CONSTRAINT orderitems_productid_fkey FOREIGN KEY (productid) REFERENCES public.products(productid);


--
-- Name: orderitems orderitems_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orderitems
    ADD CONSTRAINT orderitems_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.sellers(seller_id);


--
-- Name: orders orders_gift_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_gift_card_id_fkey FOREIGN KEY (gift_card_id) REFERENCES public.giftcards(cardid);


--
-- Name: orders orders_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid);


--
-- Name: payments payments_orderid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_orderid_fkey FOREIGN KEY (orderid) REFERENCES public.orders(orderid) ON DELETE CASCADE;


--
-- Name: product_variants product_variants_colorid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_colorid_fkey FOREIGN KEY (colorid) REFERENCES public.productcolors(colorid) ON DELETE CASCADE;


--
-- Name: product_variants product_variants_productid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_productid_fkey FOREIGN KEY (productid) REFERENCES public.products(productid) ON DELETE CASCADE;


--
-- Name: product_variants product_variants_sizeid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_sizeid_fkey FOREIGN KEY (sizeid) REFERENCES public.productsizes(sizeid) ON DELETE CASCADE;


--
-- Name: productcolors productcolors_productid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.productcolors
    ADD CONSTRAINT productcolors_productid_fkey FOREIGN KEY (productid) REFERENCES public.products(productid) ON DELETE CASCADE;


--
-- Name: productimages productimages_productid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.productimages
    ADD CONSTRAINT productimages_productid_fkey FOREIGN KEY (productid) REFERENCES public.products(productid) ON DELETE CASCADE;


--
-- Name: products products_brandid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_brandid_fkey FOREIGN KEY (brandid) REFERENCES public.brands(brandid) ON DELETE SET NULL;


--
-- Name: productsizes productsizes_productid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.productsizes
    ADD CONSTRAINT productsizes_productid_fkey FOREIGN KEY (productid) REFERENCES public.products(productid) ON DELETE CASCADE;


--
-- Name: return_requests return_requests_orderid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.return_requests
    ADD CONSTRAINT return_requests_orderid_fkey FOREIGN KEY (orderid) REFERENCES public.orders(orderid) ON DELETE CASCADE;


--
-- Name: return_requests return_requests_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.return_requests
    ADD CONSTRAINT return_requests_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid) ON DELETE CASCADE;


--
-- Name: return_seller_notes return_seller_notes_returnid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.return_seller_notes
    ADD CONSTRAINT return_seller_notes_returnid_fkey FOREIGN KEY (returnid) REFERENCES public.return_requests(returnid) ON DELETE CASCADE;


--
-- Name: return_seller_notes return_seller_notes_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.return_seller_notes
    ADD CONSTRAINT return_seller_notes_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.sellers(seller_id);


--
-- Name: reviews reviews_productid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_productid_fkey FOREIGN KEY (productid) REFERENCES public.products(productid) ON DELETE CASCADE;


--
-- Name: reviews reviews_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid) ON DELETE CASCADE;


--
-- Name: savedpaymentcards savedpaymentcards_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.savedpaymentcards
    ADD CONSTRAINT savedpaymentcards_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid);


--
-- Name: seller_payouts seller_payouts_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_payouts
    ADD CONSTRAINT seller_payouts_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(userid);


--
-- Name: seller_payouts seller_payouts_seller_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seller_payouts
    ADD CONSTRAINT seller_payouts_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES public.sellers(seller_id);


--
-- Name: sellers sellers_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sellers
    ADD CONSTRAINT sellers_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid);


--
-- Name: shipping shipping_addressid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipping
    ADD CONSTRAINT shipping_addressid_fkey FOREIGN KEY (addressid) REFERENCES public.addresses(addressid) ON DELETE CASCADE;


--
-- Name: shipping shipping_orderid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipping
    ADD CONSTRAINT shipping_orderid_fkey FOREIGN KEY (orderid) REFERENCES public.orders(orderid) ON DELETE CASCADE;


--
-- Name: usercoupons usercoupons_couponid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usercoupons
    ADD CONSTRAINT usercoupons_couponid_fkey FOREIGN KEY (couponid) REFERENCES public.coupons(couponid);


--
-- Name: usercoupons usercoupons_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usercoupons
    ADD CONSTRAINT usercoupons_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid);


--
-- Name: wishlist_shares wishlist_shares_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wishlist_shares
    ADD CONSTRAINT wishlist_shares_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid) ON DELETE CASCADE;


--
-- Name: wishlistitems wishlistitems_productid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wishlistitems
    ADD CONSTRAINT wishlistitems_productid_fkey FOREIGN KEY (productid) REFERENCES public.products(productid) ON DELETE CASCADE;


--
-- Name: wishlistitems wishlistitems_userid_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wishlistitems
    ADD CONSTRAINT wishlistitems_userid_fkey FOREIGN KEY (userid) REFERENCES public.users(userid);


--
-- PostgreSQL database dump complete
--


