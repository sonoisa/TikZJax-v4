/*************************************************************
 *
 *  Copyright (c) 2011-2021 Isao Sonobe <sonoisa@gmail.com>
 *
 *  Licensed under the Apache License, Version 2.0 (the "License");
 *  you may not use this file except in compliance with the License.
 *  You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 *  Unless required by applicable law or agreed to in writing, software
 *  distributed under the License is distributed on an "AS IS" BASIS,
 *  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *  See the License for the specific language governing permissions and
 *  limitations under the License.
 */

import {Option} from "./Option.js";

export abstract class List<T> {
	declare static Cons: typeof Cons;
	declare static Nil: typeof Nil;
	declare static empty: List<never>;
	declare static fromArray: <T>(as: T[]) => List<T>;

	abstract get isEmpty(): boolean;
	abstract at(index: number): T;
	abstract length(): number;
	abstract prepend<U>(element: U): List<T | U>;
	abstract append<U>(element: U): List<T | U>;
	abstract concat<U>(that: List<U>): List<T | U>;
	abstract foldLeft<R>(x0: R, f: (r: R, x: T) => R): R;
	abstract foldRight<R>(x0: R, f: (x: T, r: R) => R): R;
	abstract map<U>(f: (x: T) => U): List<U>;
	abstract flatMap<U>(k: (x: T) => List<U>): List<U>;
	abstract foreach(f: (x: T) => void): void;
	abstract reverse(): List<T>;
	/** The elements joined (with the delimiter, between the open and the close strings). */
	abstract mkString(): string;
	abstract mkString(delim: string): string;
	abstract mkString(open: string, delim: string): string;
	abstract mkString(open: string, delim: string, close: string): string;

	/** Whether the list has an element (then its type is Cons, which has the head and the tail). */
	nonEmpty(): this is Cons<T> {
		return !this.isEmpty;
	}

	/** The elements in an array, in their order (the inverse of List.fromArray). */
	toArray(): T[] {
		var out: T[] = [];
		this.foreach(function (x) {
			out.push(x);
		});
		return out;
	}
}

class Cons<T> extends List<T> {
	head: T;
	tail: List<T>;

	constructor(head: T, tail: List<T>) {
		super();
		this.head = head;
		this.tail = tail;
	}

	get isEmpty(): boolean {
		return false;
	}

	at(index: number): T {
		if (index < 0 || index >= this.length()) {
			throw Error("no such element at " + index + ". index must be lower than " + this.length() + ".");
		}
		// (the list has more than index elements, as checked above)
		var t: List<T> = this;
		for (var i = 0; i < index; i++) {
			t = (t as Cons<T>).tail;
		}
		return (t as Cons<T>).head;
	}

	length(): number {
		var t: List<T> = this;
		var l = 0;
		while (t.nonEmpty()) {
			l++;
			t = t.tail;
		}
		return l;
	}

	prepend<U>(element: U): List<T | U> {
		return new Cons<T | U>(element, this);
	}

	append<U>(element: U): List<T | U> {
		var result: List<T | U> = new Cons<T | U>(element, List.empty);
		this.reverse().foreach(function (e) {
			result = new Cons<T | U>(e, result);
		});
		return result;
	}

	concat<U>(that: List<U>): List<T | U> {
		var result: List<T | U> = that;
		this.reverse().foreach(function (e) {
			result = new Cons<T | U>(e, result);
		});
		return result;
	}

	foldLeft<R>(x0: R, f: (r: R, x: T) => R): R {
		var r: R, c: List<T>;
		r = f(x0, this.head);
		c = this.tail;
		while (c.nonEmpty()) {
			r = f(r, c.head);
			c = c.tail;
		}
		return r;
	}

	foldRight<R>(x0: R, f: (x: T, r: R) => R): R {
		if (this.tail.isEmpty) {
			return f(this.head, x0);
		} else {
			return f(this.head, this.tail.foldRight(x0, f));
		}
	}

	map<U>(f: (x: T) => U): List<U> {
		return new Cons(f(this.head), this.tail.map(f));
	}

	flatMap<U>(k: (x: T) => List<U>): List<U> {
		return k(this.head).concat(this.tail.flatMap(k));
	}

	foreach(f: (x: T) => void): void {
		var e: List<T> = this;
		while (e.nonEmpty()) {
			f(e.head);
			e = e.tail;
		}
	}

	reverse(): List<T> {
		var r: List<T> = List.empty;
		this.foreach(function (c) {
			r = new Cons(c, r);
		});
		return r;
	}

	mkString(...args: string[]): string {
		var open: string, delim: string, close: string;
		switch (args.length) {
			case 0:
				open = delim = close = "";
				break;
			case 1:
				delim = args[0];
				open = close = "";
				break;
			case 2:
				open = args[0];
				delim = args[1];
				close = "";
				break;
			default:
				open = args[0];
				delim = args[1];
				close = args[2];
				break;
		}
		var desc: string, nxt: List<T>;
		desc = open + (this.head as {toString(): string}).toString();
		nxt = this.tail;
		while (nxt.nonEmpty()) {
			desc += delim + (nxt.head as {toString(): string}).toString();
			nxt = nxt.tail;
		}
		desc += close;
		return desc;
	}

	override toString(): string {
		return this.mkString("[", ", ", "]");
	}

	static unapply<T>(x: Cons<T>): Option<[T, List<T>]> {
		return new Option.Some<[T, List<T>]>([x.head, x.tail]);
	}
}

List.Cons = Cons;

class Nil extends List<never> {
	constructor() {
		super();
	}

	get isEmpty(): boolean {
		return true;
	}

	at(index: number): never {
		throw new Error("cannot get element from an empty list.");
	}

	length(): number {
		return 0;
	}

	prepend<U>(element: U): List<U> {
		return new Cons<U>(element, List.empty);
	}

	append<U>(element: U): List<U> {
		return new Cons<U>(element, List.empty);
	}

	concat<U>(that: List<U>): List<U> {
		return that;
	}

	foldLeft<R>(x0: R, f: (r: R, x: never) => R): R {
		return x0;
	}

	foldRight<R>(x0: R, f: (x: never, r: R) => R): R {
		return x0;
	}

	flatMap<U>(f: (x: never) => List<U>): List<U> {
		return this;
	}

	map<U>(f: (x: never) => U): List<U> {
		return this;
	}

	foreach(f: (x: never) => void): void {}

	reverse(): List<never> {
		return this;
	}

	mkString(...args: string[]): string {
		switch (args.length) {
			case 0:
			case 1:
				return "";
			case 2:
				return args[0];
			default:
				return args[0] + args[2];
		}
	}

	override toString(): string {
		return "[]";
	}

	static unapply(x: Nil): Option<Nil> {
		return new Option.Some(x);
	}
}

export type {Cons, Nil};

List.Nil = Nil;
List.empty = new Nil();
List.fromArray = function <T>(as: T[]): List<T> {
	var list: List<T>, i;
	list = List.empty;
	i = as.length - 1;
	while (i >= 0) {
		list = new Cons(as[i], list);
		i -= 1;
	}
	return list;
};
